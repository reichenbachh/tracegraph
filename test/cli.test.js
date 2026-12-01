import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const run = (...args) => spawnSync(process.execPath, ["dist/cli.js", ...args], { encoding: "utf8" });

test("--help lists every command", () => {
  const r = run("--help");
  assert.equal(r.status, 0);
  for (const c of ["analyze", "issues", "report", "export", "check", "label"]) assert.match(r.stdout, new RegExp(`\\b${c}\\b`));
});

test("unknown command exits non-zero", () => {
  assert.notEqual(run("nope").status, 0);
});

// ---- analyze command (9.1)
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve("dist/cli.js");
const runIn = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd });
const kv = (o) => Object.entries(o).map(([key, v]) => ({ key, value: { stringValue: v } }));
const traceFile = (dir, name, traceId) => {
  const tool = (id, t, n, input) => ({ traceId, spanId: id, name: n, startTimeUnixNano: String(1742400000000000000n + BigInt(t) * 1000n),
    attributes: kv({ "openinference.span.kind": "TOOL", "tool.name": n, "input.value": input }) });
  writeFileSync(join(dir, name), JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [
    tool("p1", 1, "page_down", "{}"), tool("p2", 2, "page_down", "{}"), tool("p3", 3, "page_down", "{}"),
  ] }] }] }));
};
const workspace = () => {
  const cwd = mkdtempSync(join(tmpdir(), "tg-cli-"));
  mkdirSync(join(cwd, "traces"));
  traceFile(join(cwd, "traces"), "a.json", "trace-a");
  traceFile(join(cwd, "traces"), "b.json", "trace-b");
  writeFileSync(join(cwd, "traces", "notes.json"), "{}");
  return cwd;
};

test("analyze: success state, summary, dashboard written; no menu when not in a terminal", () => {
  const cwd = workspace();
  const r = runIn(cwd, "analyze", "traces");
  assert.equal(r.status, 0, r.stderr);
  const link = `file://${join(realpathSync(cwd), ".tracegraph", "dashboard.html")}`;
  assert.equal(r.stdout, [
    "✔ Analysis complete",
    "  Analysed 2 traces (1 file skipped)",
    `    skipped, not a trace: ${join("traces", "notes.json")}`,
    "  2 findings in 1 issue (1 new)",
    "  Saved to .tracegraph/db.sqlite (run #1)",
    `  Dashboard: ${link}`,
    "",
  ].join("\n"));
  assert.ok(existsSync(join(cwd, ".tracegraph", "db.sqlite")));
  assert.ok(existsSync(join(cwd, ".tracegraph", "dashboard.html")));
});

test("analyze in a terminal: menu -> 1 views in the terminal, 2 opens the browser, q quits", () => {
  const cwd = workspace();
  const r = spawnSync(process.execPath, [cli, "analyze", "traces", "--interactive"], {
    encoding: "utf8", cwd, input: "2\n1\n1\n\nq\nq\n", env: { ...process.env, TRACEGRAPH_OPEN: "true" } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /What next\?\n  1  View results in the terminal\n  2  Open the dashboard in your browser\n  q  Quit/);
  assert.match(r.stdout, /Opening file:\/\/.*dashboard\.html/);
  assert.match(r.stdout, /▶ #2 +TOOL page_down/);                     // opened issue 1 in the terminal
  assert.equal(r.stdout.match(/What next\?/g).length, 3);              // back to the menu after each action
});

test("analyze: second run finds nothing new", () => {
  const cwd = workspace();
  runIn(cwd, "analyze", "traces");
  assert.match(runIn(cwd, "analyze", "traces").stdout, /2 findings in 1 issue \(0 new\)\n  Saved to .tracegraph\/db.sqlite \(run #2\)/);
});

test("analyze: a single file, and several paths", () => {
  const cwd = workspace();
  assert.match(runIn(cwd, "analyze", join("traces", "a.json")).stdout, /Analysed 1 trace \(0 files skipped\)/);
  assert.match(runIn(cwd, "analyze", join("traces", "a.json"), join("traces", "b.json")).stdout, /Analysed 2 traces/);
});

test("analyze: failure state and non-zero exit for no path, missing path, no traces", () => {
  const cwd = workspace();
  mkdirSync(join(cwd, "empty"));
  const cases = [[[], /Usage: tracegraph analyze/], [["tracez"], /✖ Analysis failed: No such file or folder: tracez/], [["empty"], /✖ Analysis failed: No traces found in empty/]];
  for (const [args, msg] of cases) {
    const r = runIn(cwd, "analyze", ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, msg);
  }
});

// ---- issues, browse, dashboard (9.2-9.5)
import { readFileSync } from "node:fs";
import { openDb, readIssues } from "../dist/db.js";

const analysed = () => { const cwd = workspace(); runIn(cwd, "analyze", "traces"); return cwd; };
const runWithInput = (cwd, input, ...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd, input });

test("readIssues: ranked by count or recency, each with samples; empty database -> []", () => {
  const cwd = analysed();
  const db = openDb(cwd);
  const issues = readIssues(db);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].template, "page_down called {n} times in a row with the same arguments");
  assert.equal(issues[0].samples.length, 2);
  assert.ok(issues[0].samples[0].steps.length > 0);
  assert.deepEqual(readIssues(db, "recent").map((i) => i.fingerprint), issues.map((i) => i.fingerprint));
  assert.deepEqual(readIssues(openDb(mkdtempSync(join(tmpdir(), "tg-empty-db-")))), []);
});

test("issues: ranked table, and --json", () => {
  const cwd = analysed();
  const r = runIn(cwd, "issues");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 issues\n\n  #  count  checker          issue\n  1      2  loop             page_down called \{n\} times/);
  const json = JSON.parse(runIn(cwd, "issues", "--json").stdout);
  assert.equal(json[0].count, 2);
  assert.equal(runIn(cwd, "issues", "--sort", "bogus").status, 1);
});

test("browse: open an issue, see its timeline with the flagged step marked; no colour codes when piped", () => {
  const cwd = analysed();
  const r = runWithInput(cwd, "1\n\nq\n", "browse");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Type a number to open an issue/);
  assert.match(r.stdout, /Trace trace-a \(sample 1 of 2\)/);
  assert.match(r.stdout, /▶ #2 +TOOL page_down/);      // first repeat flagged
  assert.match(r.stdout, /• #1 +TOOL page_down/);      // evidence
  assert.ok(!r.stdout.includes("\x1b["), "no escape codes when piped");
  assert.match(runWithInput(cwd, "9\nq\n", "browse").stdout, /No issue 9/);
});

test("dashboard: two static files, no JavaScript, no network, text escaped", () => {
  const cwd = analysed();
  const r = runIn(cwd, "dashboard");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Dashboard written: file:\/\/.*\.tracegraph\/dashboard\.html/);
  const html = readFileSync(join(cwd, ".tracegraph", "dashboard.html"), "utf8");
  assert.ok(existsSync(join(cwd, ".tracegraph", "dashboard.css")));
  assert.ok(!/<script/i.test(html), "no JavaScript");
  assert.ok(!/(src|href)="https?:/i.test(html), "no network requests");
  assert.match(html, /<details>[\s\S]*<li class="flag">/);
});

test("dashboard: all text is HTML-escaped", async () => {
  const { renderDashboard } = await import("../dist/dashboard.js");
  const evil = '<script>alert("x")</script>';
  const { html } = renderDashboard([{ fingerprint: "f", detector_id: "loop", template: evil, count: 1, first_seen: "2026-12-01", last_seen: "2026-12-01", label: "unreviewed", example: evil,
    samples: [{ traceId: evil, highlight: ["s1"], evidence: [], steps: [{ position: 1, id: "s1", kind: "message", label: "user", text: evil, error: evil }] }] }], undefined);
  assert.ok(!html.includes("<script"), "no raw <script> anywhere");
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
});

test("issues/browse/dashboard before analyze: clear message", () => {
  const cwd = mkdtempSync(join(tmpdir(), "tg-none-"));
  for (const c of ["issues", "browse", "dashboard"]) assert.match(runIn(cwd, c).stderr, /Nothing analysed here yet/);
});

test("dashboard on all of TRAIL is under 200 KB", { skip: !existsSync("data/trail/benchmarking/data") }, () => {
  const cwd = mkdtempSync(join(tmpdir(), "tg-trail-"));
  runIn(cwd, "analyze", resolve("data/trail/benchmarking/data"));
  runIn(cwd, "dashboard");
  const size = readFileSync(join(cwd, ".tracegraph", "dashboard.html")).length + readFileSync(join(cwd, ".tracegraph", "dashboard.css")).length;
  assert.ok(size < 200_000, `${size} bytes`);
});
