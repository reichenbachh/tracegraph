import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { runCheckers } from "../dist/check.js";
import { loadTraces } from "../dist/trace.js";

// Example checker: flags every failed tool step.
const failedTool = {
  id: "failed-tool",
  kind: "exact",
  run: (trace) => trace.steps
    .filter((s) => s.kind === "tool" && s.error)
    .map((s) => ({ detectorId: "failed-tool", traceId: trace.id, stepId: s.id, message: `${s.tool} failed: ${s.error}`, evidence: [s.id], tool: s.tool })),
};

const tool = (id, name, error) => ({ id, spanId: id, kind: "tool", tool: name, args: {}, ...(error && { error }) });
const traceA = { id: "a", steps: [tool("a1", "search"), tool("a2", "visit", "404"), tool("a3", "visit", "timeout")] };
const traceB = { id: "b", steps: [tool("b1", "search", "rate limited")] };

test("example checker returns correctly shaped findings", () => {
  const { findings, errors } = runCheckers([traceA], [failedTool]);
  assert.deepEqual(errors, []);
  assert.deepEqual(findings[0], {
    detectorId: "failed-tool", traceId: "a", stepId: "a2", message: "visit failed: 404", evidence: ["a2"], tool: "visit",
  });
});

test("findings ordered by trace, then step, then checker, regardless of input order", () => {
  const zeta = { id: "zeta", kind: "exact", run: (t) => t.steps.map((s) => ({ detectorId: "zeta", traceId: t.id, stepId: s.id, message: "z", evidence: [] })) };
  const reversed = { id: "a", steps: [...traceA.steps] };
  const { findings } = runCheckers([traceB, reversed], [zeta, failedTool]);
  assert.deepEqual(findings.map((f) => `${f.traceId}/${f.stepId}/${f.detectorId}`), [
    "a/a1/zeta", "a/a2/failed-tool", "a/a2/zeta", "a/a3/failed-tool", "a/a3/zeta", "b/b1/failed-tool", "b/b1/zeta",
  ]);
});

test("a checker that crashes is reported and the others still run", () => {
  const crashOnB = { id: "crashy", kind: "exact", run: (t) => { if (t.id === "b") throw new Error("boom"); return []; } };
  const { findings, errors } = runCheckers([traceA, traceB], [crashOnB, failedTool]);
  assert.deepEqual(errors, [{ detectorId: "crashy", traceId: "b", message: "boom" }]);
  assert.equal(findings.length, 3);
});

test("disabled checkers are not run", () => {
  let ran = false;
  const spy = { id: "spy", kind: "exact", run: () => ((ran = true), []) };
  const { findings } = runCheckers([traceA], [spy, failedTool], { disabled: ["spy", "failed-tool"] });
  assert.equal(ran, false);
  assert.deepEqual(findings, []);
});

const trail = "data/trail/benchmarking/data";
test("runs on all of TRAIL, same output twice", { skip: !existsSync(trail) }, () => {
  const { traces } = loadTraces([trail]);
  const first = runCheckers(traces, [failedTool]);
  const second = runCheckers(traces, [failedTool]);
  assert.deepEqual(first.errors, []);
  assert.ok(first.findings.length > 0);
  assert.deepEqual(first, second);
});
