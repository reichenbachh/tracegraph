import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { templateOf, fingerprint, fingerprintOf, sampleOf } from "../dist/group.js";
import { execFileSync } from "node:child_process";
import { runCheckers } from "../dist/check.js";
import { checkers } from "../dist/checkers/index.js";
import { loadTraces } from "../dist/trace.js";

test("findings that differ only in values give the same template", () => {
  const same = (...ms) => assert.equal(new Set(ms.map(templateOf)).size, 1, ms.join(" | "));
  same("visit_page used https://github.com/numpy/numpy/issues/9533/timeline, never seen earlier",
       "visit_page used https://github.com/numpy/numpy/issues/26843/timeline, never seen earlier");
  same("page_down called 3 times in a row with the same arguments, failing every time",
       "page_down called 7 times in a row with the same arguments, failing every time");
  same("placeOrder used Item-007, never seen earlier", "placeOrder used ORD-123, never seen earlier");
  same("inspect_file_as_text used Greetham_Uncoupled_2008.pdf, never seen earlier",
       "inspect_file_as_text used data/gaia/x.jsonld, never seen earlier");
});

test("the placeholders", () => {
  assert.equal(templateOf("visit_page used https://a.com/x, never seen earlier"), "visit_page used {url}, never seen earlier");
  assert.equal(templateOf("placeOrder used Item-007, never seen earlier"), "placeOrder used {id}, never seen earlier");
  assert.equal(templateOf("open used report.pdf, never seen earlier"), "open used {path}, never seen earlier");
  assert.equal(templateOf("search called 4 times in a row"), "search called {n} times in a row");
  assert.equal(templateOf("lookup used 3f2b8c1e-9d4a-4b6f-8e2a-1c3d5e7f9a0b"), "lookup used {id}");
});

test("URLs containing commas and brackets are replaced whole", () => {
  assert.equal(templateOf("visualizer used https://upload.wikimedia.org/c/Perwanger,_Christoph_(aus_Thieme).jpg, never seen earlier"),
    "visualizer used {url}, never seen earlier");
});

test("different mistakes give different templates", () => {
  const ms = [
    "visit_page used https://a.com/x, never seen earlier",
    "find_archived_url used https://a.com/x, never seen earlier",       // different tool
    "inspect_file_as_text used report.pdf, never seen earlier",           // path, not url
    "inspect_file_as_text used https://a.com/r.pdf, never seen earlier",  // url, not path
    "page_down called 3 times in a row with the same arguments",
    "page_down called 3 times in a row with the same arguments, failing every time",
  ];
  assert.equal(new Set(ms.map(templateOf)).size, ms.length);
});

test("words without values are left alone", () => {
  const m = "the agent stopped early, e.g. before answering";
  assert.equal(templateOf(m), m);
});

const trail = "data/trail/benchmarking/data";
test("TRAIL: 31 findings collapse into 6 templates", { skip: !existsSync(trail) }, () => {
  const { findings } = runCheckers(loadTraces([trail]).traces, checkers);
  assert.equal(findings.length, 31);
  assert.equal(new Set(findings.map((f) => `${f.detectorId}|${templateOf(f.message)}`)).size, 6);
});

// ---- fingerprints (8.2)

test("fingerprint: same inputs give the same 12-character ID, even in a separate process", () => {
  const here = fingerprint("loop", "page_down", "page_down called {n} times");
  assert.match(here, /^[0-9a-f]{12}$/);
  assert.equal(fingerprint("loop", "page_down", "page_down called {n} times"), here);
  const other = execFileSync(process.execPath, ["--input-type=module", "-e",
    `import { fingerprint } from "./dist/group.js"; process.stdout.write(fingerprint("loop", "page_down", "page_down called {n} times"))`], { encoding: "utf8" });
  assert.equal(other, here);
});

test("fingerprint: changing any one part changes it; parts can't run into each other", () => {
  const base = fingerprint("invented-value", "visit_page", "visit_page used {url}, never seen earlier");
  assert.notEqual(fingerprint("loop", "visit_page", "visit_page used {url}, never seen earlier"), base);
  assert.notEqual(fingerprint("invented-value", "find_archived_url", "visit_page used {url}, never seen earlier"), base);
  assert.notEqual(fingerprint("invented-value", "visit_page", "visit_page used {path}, never seen earlier"), base);
  assert.notEqual(fingerprint("a", "bc", "x"), fingerprint("ab", "c", "x"));
});

test("fingerprintOf: two findings about the same mistake share a fingerprint", () => {
  const f = (message) => ({ detectorId: "invented-value", traceId: "t", stepId: "s", evidence: [], tool: "visit_page", message });
  assert.equal(fingerprintOf(f("visit_page used https://a.com/1, never seen earlier")), fingerprintOf(f("visit_page used https://b.com/2, never seen earlier")));
});

test("TRAIL: 31 findings -> 6 fingerprints", { skip: !existsSync(trail) }, () => {
  const { findings } = runCheckers(loadTraces([trail]).traces, checkers);
  assert.equal(new Set(findings.map(fingerprintOf)).size, 6);
});

// ---- samples (8.4)
const longTrace = (n) => ({ id: "t", steps: Array.from({ length: n }, (_, i) => (
  i % 2 ? { id: `s${i + 1}`, kind: "tool", tool: "page_down", args: {}, ...(i === 21 && { error: "bad arg" }) }
        : { id: `s${i + 1}`, kind: "message", role: "user", text: "x".repeat(1000) }
)) });

test("sampleOf: keeps the first step and 3 steps either side of flagged/evidence steps; marks gaps", () => {
  const f = { detectorId: "loop", traceId: "t", stepId: "s22", message: "m", evidence: ["s10"] };
  const s = sampleOf(longTrace(40), [f]);
  assert.deepEqual(s.highlight, ["s22"]);
  assert.deepEqual(s.evidence, ["s10"]);
  assert.deepEqual(s.steps.map((x) => x.skipped !== undefined ? `skip ${x.skipped}` : x.position),
    [1, "skip 5", 7, 8, 9, 10, 11, 12, 13, "skip 5", 19, 20, 21, 22, 23, 24, 25, "skip 15"]);
  assert.equal(s.steps.find((x) => x.position === 22).error, "bad arg");
});

test("sampleOf: every field is cut to 200 characters", () => {
  const s = sampleOf(longTrace(5), [{ detectorId: "loop", traceId: "t", stepId: "s3", message: "m", evidence: [] }]);
  const msg = s.steps.find((x) => x.kind === "message");
  assert.equal(msg.text.length, 201); // 200 + "…"
  assert.ok(JSON.stringify(s).length < 2000);
});
