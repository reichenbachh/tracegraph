// Shows one trace moving through the pipeline, stage by stage, as JSON:
//   STAGE 1  spans read from the file
//   STAGE 2  steps (normalised)
//   STAGE 3  references extracted from each tool call's arguments
//   STAGE 4  entity index: where each referenced value first appeared (given or used)
//   STAGE 5  findings (what the checkers flagged), each with its template and fingerprint (ID of the kind of mistake)
//   STAGE 6  database rows: the run, issues, findings and samples as saved (in a throwaway database, not yours)
//
// Usage:
//   npm run show                                   example: a TRAIL trace with a loop
//   npm run show -- <file-or-folder> <traceId>     any trace (first few ID characters are enough)
//   npm run show -- <file-or-folder>               list traces with step and finding counts
//   npm run show -- --args '<json>'                try the reference extractor on your own tool arguments
//   npm run show -- --demo-index                   entity index on a small made-up order conversation
//   npm run show -- --analyse [path]               the whole pipeline on a folder (default: TRAIL), run twice
//                                                  into a throwaway database: summaries, issues table, findings compared
// Flags: --all   show every span and step, not just the ones behind the findings
//        --full  don't shorten long text
import { readSpans } from "../dist/read.js";
import { normalise } from "../dist/trace.js";
import { runCheckers } from "../dist/check.js";
import { checkers } from "../dist/checkers/index.js";
import { templateOf, fingerprintOf } from "../dist/group.js";
import { openDb, saveRun } from "../dist/db.js";
import { analyse } from "../dist/analyse.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Saves findings as one run in a throwaway database and returns the rows, exactly as stored. */
function savedRows(source, traceList, findings) {
  const db = openDb(mkdtempSync(join(tmpdir(), "tracegraph-show-")));
  saveRun(db, { startedAt: new Date().toISOString(), source, traceCount: traceList.length }, findings, traceList);
  const rows = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  return {
    runs: rows("SELECT * FROM runs"),
    issues: rows("SELECT * FROM issues ORDER BY count DESC"),
    findings: rows("SELECT * FROM findings ORDER BY id"),
    samples: rows("SELECT fingerprint, trace_id, steps FROM samples ORDER BY fingerprint, trace_id").map((r) => ({ ...r, steps: JSON.parse(r.steps) })),
  };
}
import { extractReferences, matchKey, buildEntityIndex } from "../dist/entities.js";

// Reference + the key used to match it against other spellings.
const refsWithKeys = (a) => extractReferences(a).map((r) => ({ ...r, matchKey: matchKey(r.value, r.type) }));

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);

if (flag("--args")) {
  const input = args[args.indexOf("--args") + 1];
  let parsed;
  try { parsed = JSON.parse(input); } catch { console.error(`Not valid JSON: ${input}`); process.exit(1); }
  console.log("TOOL ARGUMENTS:\n" + JSON.stringify(parsed, null, 2));
  console.log("\nREFERENCES FOUND (with the key used for matching):\n" + JSON.stringify(refsWithKeys(parsed), null, 2));
  process.exit(0);
}

if (flag("--demo-index")) {
  const steps = [
    { id: "1", kind: "message", role: "user", text: "Place an order for Item-001 which is an apple" },
    { id: "2", kind: "tool", tool: "searchProducts", args: { query: "apple" }, result: [{ itemId: "Item-001", name: "apple" }, { itemId: "Item-002", name: "pear" }] },
    { id: "3", kind: "tool", tool: "placeOrder", args: { itemId: "Item-001", quantity: 1 } },
    { id: "4", kind: "tool", tool: "placeOrder", args: { itemId: "Item-007", quantity: 1 } },
  ];
  console.log("STEPS:\n" + steps.map((s, i) => `  #${i + 1} ${JSON.stringify(s)}`).join("\n"));
  const idx = [...buildEntityIndex({ id: "demo", steps }).values()];
  console.log("\nENTITY INDEX:\n" + JSON.stringify(idx.map((e) => ({ key: e.key, firstSeen: e.sightings[0].role, sightings: e.sightings })), null, 2));
  process.exit(0);
}

if (flag("--analyse")) {
  const target = args.filter((a) => !a.startsWith("--"))[0] ?? "data/trail/benchmarking/data";
  const db = openDb(mkdtempSync(join(tmpdir(), "tracegraph-analyse-")));
  const rows = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  for (const n of [1, 2]) {
    const t0 = performance.now();
    const summary = analyse([target], db);
    console.log(`RUN ${n} (${Math.round(performance.now() - t0)} ms):\n` + JSON.stringify({ ...summary, skipped: summary.skipped.length ? summary.skipped : [] }, null, 2));
  }
  console.log("\nISSUES TABLE after both runs (counts include both):");
  for (const r of rows("SELECT fingerprint, detector_id, template, count, label FROM issues ORDER BY count DESC")) console.log("  " + JSON.stringify(r));
  const perRun = (id) => JSON.stringify(rows(`SELECT fingerprint, trace_id, step_id, message, evidence FROM findings WHERE run_id = ${id} ORDER BY id`));
  console.log(`\nFINDINGS: run 1 has ${rows("SELECT id FROM findings WHERE run_id = 1").length}, run 2 has ${rows("SELECT id FROM findings WHERE run_id = 2").length}; identical: ${perRun(1) === perRun(2) ? "YES" : "NO"}`);
  console.log(`SAMPLES: ${rows("SELECT 1 FROM samples").length} (still at most 3 per issue after the second run)`);
  process.exit(0);
}

let [path, id] = args.filter((a) => !a.startsWith("--"));
if (!path) [path, id] = ["data/trail/benchmarking/data", "5f3a0a7f"];

const { traces } = readSpans([path]);
const json = (v) => JSON.stringify(v, (_, x) => (!flag("--full") && typeof x === "string" && x.length > 200 ? x.slice(0, 200) + "…" : x), 2);
const line = (title) => console.log(`\n${"=".repeat(70)}\n${title}\n${"=".repeat(70)}`);

if (!id) {
  const all = [];
  for (const [tid, spans] of [...traces].sort()) {
    const trace = normalise(tid, spans);
    const { findings } = runCheckers([trace], checkers);
    console.log(`${tid}  ${spans.length} spans -> ${trace.steps.length} steps -> ${findings.length} findings`);
    all.push(...findings);
  }
  const groups = new Map();
  for (const f of all) { const k = `${fingerprintOf(f)}  ${f.detectorId} | ${templateOf(f.message)}`; groups.set(k, (groups.get(k) ?? 0) + 1); }
  console.log(`\nKINDS OF MISTAKE: ${all.length} findings share ${groups.size} fingerprints (each is one future issue)`);
  console.log(`  count  fingerprint   checker | template`);
  for (const [k, n] of [...groups].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${k}`);
  const saved = savedRows(path, [...traces].map(([tid, sp]) => normalise(tid, sp)), all);
  console.log(`\nSAVED TO THE DATABASE (throwaway copy): 1 run, ${saved.issues.length} issues, ${saved.findings.length} findings, ${saved.samples.length} samples`);
  console.log("runs table:\n" + JSON.stringify(saved.runs, null, 2));
  console.log("issues table:\n" + JSON.stringify(saved.issues, null, 2));
  console.log(`findings table: ${saved.findings.length} rows, first one:\n` + JSON.stringify(saved.findings[0], null, 2));
  console.log(`samples table (up to 3 trimmed traces per issue): ${saved.samples.map((r) => `${r.fingerprint}/${r.trace_id.slice(0, 8)} ${JSON.stringify(r.steps).length} bytes`).join(", ")}`);
  process.exit(0);
}

const tid = [...traces.keys()].find((k) => k.startsWith(id));
if (!tid) { console.error(`No trace starting with ${id}`); process.exit(1); }
const spans = traces.get(tid);
const trace = normalise(tid, spans);
const { findings, errors } = runCheckers([trace], checkers);

// Focus on what the findings point at, unless --all or there are no findings.
const focus = !flag("--all") && findings.length > 0;
const stepIds = new Set(findings.flatMap((f) => [f.stepId, ...f.evidence]));
const shownSteps = focus ? trace.steps.filter((s) => stepIds.has(s.id)) : trace.steps;
const spanIds = new Set(shownSteps.map((s) => s.spanId));
const shownSpans = focus ? spans.filter((s) => spanIds.has(s.spanId)).sort((a, b) => a.start - b.start) : spans;

console.log(`Trace ${tid}`);
console.log(`${spans.length} spans  ->  ${trace.steps.length} steps  ->  ${findings.length} finding(s)`);
console.log(`Checkers run: ${checkers.map((c) => c.id).join(", ")}`);
if (focus) console.log(`Showing only the spans and steps behind the findings (add --all for everything).`);

line(`STAGE 1: SPANS READ FROM THE FILE (${shownSpans.length} of ${spans.length})`);
console.log(json(shownSpans));

line(`STAGE 2: STEPS AFTER NORMALISING (${shownSteps.length} of ${trace.steps.length})`);
console.log(json(shownSteps.map((s) => ({ position: trace.steps.indexOf(s) + 1, ...s }))));

const toolSteps = trace.steps.filter((s) => s.kind === "tool");
const withRefs = toolSteps.map((s) => ({ position: trace.steps.indexOf(s) + 1, tool: s.tool, args: s.args, references: refsWithKeys(s.args) }));
line(`STAGE 3: REFERENCES IN TOOL ARGUMENTS (${withRefs.reduce((n, x) => n + x.references.length, 0)} found in ${toolSteps.length} tool calls)`);
console.log("One line per tool call. References are values that point at something (URL, file, ID); free text is skipped. matchKey is how it will be matched.\n");
for (const x of withRefs) console.log(JSON.stringify(x, (_, v) => (typeof v === "string" && v.length > 90 ? v.slice(0, 90) + "…" : v)));

const index = [...buildEntityIndex(trace).values()];
line(`STAGE 4: ENTITY INDEX (${index.length} values used; ${index.filter((e) => e.sightings[0].role === "used").length} used before anyone gave them)`);
console.log("For each value the agent used: every place it appeared, in order. firstSeen 'used' = never given before use.\n");
console.log(index.length ? json(index.map((e) => ({ key: e.key, type: e.type, firstSeen: e.sightings[0].role, sightings: e.sightings }))) : "No references used in this trace.");

line(`STAGE 5: FINDINGS (${findings.length})`);
console.log(findings.length ? json(findings.map((f) => ({ ...f, template: templateOf(f.message), fingerprint: fingerprintOf(f) }))) : "No checker flagged anything in this trace.");
if (errors.length) console.log(`\nChecker errors: ${json(errors)}`);

const saved = savedRows(path, [trace], findings);
line(`STAGE 6: DATABASE ROWS (this trace saved as one run, in a throwaway database)`);
console.log("runs table:\n" + json(saved.runs));
console.log("\nissues table (one row per kind of mistake):\n" + json(saved.issues));
console.log("\nfindings table (one row per finding, linked to the run and the issue):\n" + json(saved.findings));
console.log("\nsamples table (trimmed copy of this trace per issue, for the report; long text cut, far-away steps skipped):");
for (const r of saved.samples) {
  console.log(`  issue ${r.fingerprint}: highlight ${JSON.stringify(r.steps.highlight)}, evidence ${JSON.stringify(r.steps.evidence)}`);
  for (const x of r.steps.steps) console.log("    " + JSON.stringify(x, (_, v) => (typeof v === "string" && v.length > 80 ? v.slice(0, 80) + "…" : v)));
}
