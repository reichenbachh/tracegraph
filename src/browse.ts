import { createInterface } from "node:readline";
import type { IssueView, latestRun } from "./db.js";
import type { Sample, SampleStep } from "./group.js";

type Run = ReturnType<typeof latestRun>;

/** ANSI colours, or plain text when output isn't a terminal (piped, saved to a file) or NO_COLOR is set. */
export function colours(on: boolean) {
  const c = (code: string) => (s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { bold: c("1"), dim: c("2"), red: c("31"), green: c("32"), yellow: c("33"), cyan: c("36"), inverse: c("7;31") };
}
type Colours = ReturnType<typeof colours>;

/** One step of a sample as a single line of text: what happened, then its error if any. */
export function stepText(s: SampleStep): string {
  const what =
    s.kind === "tool" ? `${s.args ?? ""}${s.result !== undefined ? `  →  ${s.result}` : ""}` :
    s.kind === "span" ? "failed" :
    s.text || "(no text)";
  return what.replace(/\s+/g, " ");
}

export const kindLabel = (s: SampleStep) =>
  s.kind === "tool" ? `TOOL ${s.label}` : s.kind === "llm" ? `AI${s.label ? ` (${s.label})` : ""}` : s.kind === "message" ? s.label.toUpperCase() : `FAILED ${s.label}`;

const fit = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Header line for the latest run. */
export function runLine(run: Run): string {
  return run ? `Run #${run.id} · ${run.startedAt.slice(0, 16).replace("T", " ")} · ${run.traces} traces · ${run.findings} findings` : "No runs yet";
}

/** The ranked list of issues, numbered, fitting an 80-column terminal. */
export function issueTable(issues: IssueView[], c: Colours, width = 80): string {
  if (!issues.length) return "No issues found. Run: tracegraph analyze <file-or-folder>";
  const rows = issues.map((i, n) =>
    `${String(n + 1).padStart(3)}  ${String(i.count).padStart(5)}  ${i.detector_id.padEnd(15)}  ${fit(i.template, width - 32)}`);
  return [c.dim("  #  count  checker          issue"), ...rows].join("\n");
}

/** One issue in full: what it is, how often, and each sample trace as a timeline with the flagged step highlighted. */
export function issueDetail(i: IssueView, c: Colours, width = 100): string {
  const out = [
    c.bold(i.template),
    `${i.count} findings · checker ${i.detector_id} · first seen ${i.first_seen.slice(0, 10)} · last seen ${i.last_seen.slice(0, 10)} · fingerprint ${i.fingerprint} · ${i.label}`,
    `Example: ${i.example}`,
  ];
  i.samples.forEach((s, n) => out.push("", c.cyan(`Trace ${s.traceId} (sample ${n + 1} of ${i.samples.length})`), ...timeline(s, c, width)));
  if (!i.samples.length) out.push("", c.dim("No sample traces saved for this issue."));
  return out.join("\n");
}

function timeline(s: Sample, c: Colours, width: number): string[] {
  return s.steps.map((st) => {
    if ("skipped" in st) return c.dim(`        … ${st.skipped} steps skipped …`);
    const flagged = s.highlight.includes(st.id), evidence = s.evidence.includes(st.id);
    const marker = flagged ? "▶" : evidence ? "•" : " ";
    const head = `${marker} #${String(st.position).padEnd(4)} ${fit(kindLabel(st), 26).padEnd(26)} `;
    let line = head + fit(stepText(st), Math.max(20, width - head.length));
    if (st.error) line += `\n${" ".repeat(head.length)}✖ ${fit(st.error.replace(/\s+/g, " "), width - head.length - 2)}`;
    return flagged ? c.inverse(line) : evidence ? c.yellow(line) : st.error ? c.red(line) : line;
  });
}

/** Reads typed lines one at a time; resolves null at end of input. One reader per process, shared by menus. */
export function lineReader() {
  const it = createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]();
  return async (): Promise<string | null> => {
    const r = await it.next();
    return r.done ? null : String(r.value);
  };
}
export type Ask = ReturnType<typeof lineReader>;

/**
 * Interactive browser: numbered list of issues; type a number to open one, Enter to go back, q to leave.
 * Works with piped input too (reads lines until q or end of input).
 */
export async function browse(issues: IssueView[], run: Run, opts: { colour: boolean; width?: number; ask: Ask }) {
  const c = colours(opts.colour);
  const list = () => `\n${c.bold("TraceGraph")} · ${runLine(run)} · ${issues.length} issues\n\n${issueTable(issues, c)}\n\n${c.dim("▶ flagged step  • evidence")}\nType a number to open an issue, q to leave: `;
  process.stdout.write(list());
  if (!issues.length) return;
  for (let raw = await opts.ask(); raw !== null; raw = await opts.ask()) {
    const answer = raw.trim().toLowerCase();
    if (answer === "q" || answer === "quit") break;
    const n = Number(answer);
    if (Number.isInteger(n) && n >= 1 && n <= issues.length) {
      process.stdout.write(`\n${issueDetail(issues[n - 1], c, opts.width)}\n\n${c.dim("Enter: back to the list · q: leave")} `);
    } else {
      process.stdout.write(answer ? `\nNo issue ${raw.trim()}. Type 1-${issues.length}, or q to leave: ` : list());
    }
  }
  process.stdout.write("\n");
}
