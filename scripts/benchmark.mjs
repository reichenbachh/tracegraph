// npm run benchmark: run TraceGraph on TRAIL and compare with the errors humans marked (the answer key).
import { existsSync } from "node:fs";
import { loadTraces } from "../dist/trace.js";
import { runCheckers } from "../dist/check.js";
import { checkers } from "../dist/checkers/index.js";
import { loadTrailLabels, overview, score } from "../dist/benchmark.js";

const root = "data/trail/benchmarking";
if (!existsSync(root)) { console.error("TRAIL not found. Run: ./scripts/download-trail.sh"); process.exit(1); }

const t0 = performance.now();
const { traces } = loadTraces([`${root}/data`]);
const { findings } = runCheckers(traces, checkers);
const seconds = (performance.now() - t0) / 1000;
const labels = loadTrailLabels(root);
const o = overview(traces, findings, labels);
const perChecker = score(traces, findings, labels);
const pct = (a, b) => `${Math.round((100 * a) / b)}%`;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

console.log(`
TRAIL BENCHMARK
${traces.length} real agent traces. Humans read them and marked ${o.errors} errors: that's the answer key.
TraceGraph read the same traces in ${seconds.toFixed(1)} s and flagged ${o.findings} problems.

HOW MUCH DID IT CATCH?
  Errors caught    ${o.caught} of ${o.errors}  (${pct(o.caught, o.errors)})    missed ${o.errors - o.caught} (${pct(o.errors - o.caught, o.errors)})
  Traces flagged   ${o.tracesFlagged} of the ${o.tracesWithErrors} traces that contain errors  (${pct(o.tracesFlagged, o.tracesWithErrors)})

HOW MUCH OF WHAT IT FLAGGED DID HUMANS ALSO MARK?
  ${o.onMarkedStep} of ${o.findings} flagged problems (${pct(o.onMarkedStep, o.findings)}) are on a step humans marked as an error.
  The rest aren't necessarily wrong: humans didn't mark every error. They're listed at the bottom to check.

WHAT KINDS OF ERROR DOES IT CATCH?  (humans marked → TraceGraph caught)
${o.categories.map((c) => `  ${c.category.padEnd(34)} ${String(c.marked).padStart(4)}   caught ${String(c.caught).padStart(3)}   ${c.checkers.length ? `checker: ${c.checkers.join(", ")}` : "no checker yet"}`).join("\n")}
  "caught" counts any finding that lands on the error, even from a checker aimed at another kind
  (e.g. the broken page_down calls loop flags were filed by humans under Formatting Errors).
`);

for (const s of perChecker) {
  console.log(`CHECKER ${s.checker}: flagged ${s.findings}, of which ${s.matched} on a human-marked step · caught ${s.caught} of ${s.targetLabels} "${s.targets.join(", ")}" errors`);
  if (s.falseAlarms.length) console.log(`  Flagged, but humans didn't mark it (check whether it's real):\n${s.falseAlarms.slice(0, 3).map((f) => `    ${f.traceId.slice(0, 8)}  ${cut(f.message, 110)}`).join("\n")}`);
  if (s.misses.length) console.log(`  Missed (humans marked it, TraceGraph didn't flag it):\n${s.misses.slice(0, 3).map((l) => `    ${l.traceId.slice(0, 8)}  ${cut(l.description ?? "", 110)}`).join("\n")}`);
  console.log();
}
