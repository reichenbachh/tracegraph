#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const commands: Record<string, string> = {
  analyze: "Find failures in trace files and group them into issues",
  issues: "List issues ranked in the terminal (--sort count|recent, --json)",
  browse: "Explore issues in the terminal: open one to see its traces, bad step highlighted",
  dashboard: "Write a one-page HTML dashboard of everything found (.tracegraph/dashboard.html)",
  report: "Write a self-contained HTML report",
  export: "Write current issues to a baseline JSON file",
  check: "Compare against a baseline; exit non-zero if worse",
  label: "Mark an issue as real or noise",
};

const help = `Usage: tracegraph <command> [options]

Commands:
${Object.entries(commands).map(([c, d]) => `  ${c.padEnd(10)}${d}`).join("\n")}
`;

const [cmd, ...rest] = process.argv.slice(2);

const fail = (message: string) => {
  console.error(message);
  process.exitCode = 1;
};

if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
  process.stdout.write(help);
} else if (cmd === "analyze") {
  await analyzeCommand(rest);
} else if (cmd === "issues" || cmd === "browse" || cmd === "dashboard") {
  await viewCommand(cmd, rest);
} else if (cmd in commands) {
  fail(`tracegraph ${cmd}: not implemented yet`);
} else {
  fail(`Unknown command: ${cmd}\n\n${help}`);
}

function isInteractive(args: string[]) {
  return args.includes("--interactive") || (Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY));
}
function useColour() {
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
}

/**
 * tracegraph analyze <file-or-folder>...  Runs the pipeline, saves to .tracegraph/db.sqlite here, writes the dashboard,
 * prints a clear success or failure state. In a terminal it then offers: view in the terminal, open in the browser, quit.
 */
async function analyzeCommand(args: string[]) {
  const paths = args.filter((a) => !a.startsWith("--"));
  const { colours } = await import("./browse.js");
  const c = colours(useColour());
  const failed = (message: string) => fail(`${c.red("✖ Analysis failed")}: ${message}`);
  if (!paths.length) return fail("Usage: tracegraph analyze <file-or-folder>...");
  const missing = paths.find((p) => !existsSync(p));
  if (missing) return failed(`No such file or folder: ${missing}`);

  // loaded here so --help doesn't open SQLite
  const { openDb } = await import("./db.js");
  const { analyse } = await import("./analyse.js");
  const db = openDb();
  let s;
  try {
    s = analyse(paths, db);
  } catch (e) {
    db.close();
    return failed(e instanceof Error ? e.message : String(e));
  }
  const dashboard = writeDashboard(db, await import("./db.js"), await import("./dashboard.js"));
  db.close();

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  console.log(`${c.green("✔")} ${c.bold("Analysis complete")}`);
  console.log(`  Analysed ${plural(s.traces, "trace")} (${plural(s.skipped.length, "file")} skipped)`);
  for (const f of s.skipped.slice(0, 5)) console.log(`    skipped, not a trace: ${f}`);
  if (s.skipped.length > 5) console.log(`    … and ${s.skipped.length - 5} more`);
  console.log(`  ${plural(s.findings, "finding")} in ${plural(s.issues, "issue")} (${s.newIssues} new)`);
  for (const e of s.checkerErrors) console.log(`  ${c.yellow("!")} checker ${e.detectorId} crashed on trace ${e.traceId}: ${e.message}`);
  console.log(`  Saved to .tracegraph/db.sqlite (run #${s.runId})`);
  console.log(`  Dashboard: ${dashboard}`);

  if (isInteractive(args)) await resultsMenu(dashboard);
}

/** After analyze: 1 = view in the terminal, 2 = open the dashboard in the browser, q = quit. */
async function resultsMenu(dashboard: string) {
  const { browse, lineReader, colours } = await import("./browse.js");
  const { openDb, readIssues, latestRun } = await import("./db.js");
  const c = colours(useColour());
  const ask = lineReader();
  const menu = `\n${c.bold("What next?")}\n  1  View results in the terminal\n  2  Open the dashboard in your browser\n  q  Quit\n> `;
  process.stdout.write(menu);
  for (let raw = await ask(); raw !== null; raw = await ask()) {
    const answer = raw.trim().toLowerCase();
    if (answer === "q" || answer === "quit") break;
    if (answer === "1") {
      const db = openDb();
      const issues = readIssues(db), run = latestRun(db);
      db.close();
      await browse(issues, run, { colour: useColour(), width: process.stdout.columns || 100, ask });
    } else if (answer === "2") {
      process.stdout.write(openInBrowser(dashboard) ? `Opening ${dashboard}\n` : `Couldn't open a browser. Open this link: ${dashboard}\n`);
    } else if (answer) {
      process.stdout.write("Type 1, 2 or q.\n");
    }
    process.stdout.write(menu);
  }
  process.stdout.write("\n");
  process.stdin.destroy(); // let the process exit
}

/** Opens a link in the default browser. TRACEGRAPH_OPEN overrides the opener command (used by tests). */
function openInBrowser(link: string): boolean {
  const [cmd, args] = process.env.TRACEGRAPH_OPEN ? [process.env.TRACEGRAPH_OPEN, [link]]
    : process.platform === "darwin" ? ["open", [link]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", link]]
    : ["xdg-open", [link]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
    return true;
  } catch {
    return false;
  }
}

/** Writes .tracegraph/dashboard.html + .css from the database; returns its file:// link. */
function writeDashboard(db: any, dbm: typeof import("./db.js"), dash: typeof import("./dashboard.js")): string {
  const { html, css } = dash.renderDashboard(dbm.readIssues(db), dbm.latestRun(db));
  writeFileSync(".tracegraph/dashboard.html", html);
  writeFileSync(".tracegraph/dashboard.css", css);
  return pathToFileURL(resolve(".tracegraph/dashboard.html")).href;
}

/** issues / browse / dashboard: read what analyze saved and show it. */
async function viewCommand(cmd: string, args: string[]) {
  if (!existsSync(".tracegraph/db.sqlite")) return fail("Nothing analysed here yet. Run: tracegraph analyze <file-or-folder>");
  const dbm = await import("./db.js");
  const db = dbm.openDb();
  const sortArg = args.includes("--sort") ? args[args.indexOf("--sort") + 1] : "count";
  if (sortArg !== "count" && sortArg !== "recent") { db.close(); return fail("--sort must be count or recent"); }
  const { issueTable, runLine, colours, browse, lineReader } = await import("./browse.js");

  if (cmd === "dashboard") {
    const link = writeDashboard(db, dbm, await import("./dashboard.js"));
    db.close();
    return console.log(`Dashboard written: ${link}`);
  }
  const issues = dbm.readIssues(db, sortArg), run = dbm.latestRun(db);
  db.close();
  if (cmd === "issues") {
    if (args.includes("--json")) return console.log(JSON.stringify(issues.map(({ samples, ...i }) => i), null, 2));
    console.log(`${runLine(run)} · ${issues.length} issues\n\n${issueTable(issues, colours(useColour()), process.stdout.columns || 80)}`);
  } else {
    await browse(issues, run, { colour: useColour(), width: process.stdout.columns || 100, ask: lineReader() });
    process.stdin.destroy();
  }
}
