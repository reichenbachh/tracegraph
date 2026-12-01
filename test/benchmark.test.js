import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadTrailLabels, score } from "../dist/benchmark.js";

test("loadTrailLabels: tolerates trailing commas, normalises category spellings", () => {
  const root = mkdtempSync(join(tmpdir(), "tg-labels-"));
  mkdirSync(join(root, "processed_annotations_gaia"));
  writeFileSync(join(root, "processed_annotations_gaia", "a.json"),
    '{"trace_id":"a","errors":[{"category":"Formatting Errors","location":"s1","impact":"LOW"},{"category":"Formatting Errors","location":"s2"},],}');
  writeFileSync(join(root, "processed_annotations_gaia", "b.json"),
    '{"trace_id":"b","errors":[{"category":"Formatting Error","location":"s3"},{"category":"Instruction non complience","location":"s4"},{"category":"Instruction Non-compliance","location":"s5"},{"category":"Instruction Non-compliance","location":"s6"}]}');
  const labels = loadTrailLabels(root);
  assert.deepEqual(labels.map((l) => l.category), ["Formatting Errors", "Formatting Errors", "Formatting Errors", "Instruction Non-compliance", "Instruction Non-compliance", "Instruction Non-compliance"]);
});

test("score: precision and recall on a tiny case with a known answer", () => {
  // trace t: ai1 asks for tool1 (loop flagged at tool1), ai2 asks for tool2 (invented flagged at tool2)
  const step = (id, kind) => ({ id, spanId: id, kind, ...(kind === "llm" ? { text: "", toolCalls: [] } : { tool: "x", args: {} }) });
  const trace = { id: "t", steps: [step("ai1", "llm"), step("tool1", "tool"), step("ai2", "llm"), step("tool2", "tool"), step("tool3", "tool")] };
  const f = (detectorId, stepId) => ({ detectorId, traceId: "t", stepId, message: "m", evidence: [] });
  const findings = [f("loop", "tool1"), f("invented-value", "tool2"), f("invented-value", "tool3")];
  const labels = [
    { traceId: "t", category: "Resource Abuse", location: "ai1", impact: "" },      // on the AI step that asked for tool1 -> matches loop
    { traceId: "t", category: "Resource Abuse", location: "elsewhere", impact: "" }, // missed
    { traceId: "t", category: "Resource Not Found", location: "tool2", impact: "" }, // matches invented at tool2
  ];
  const s = Object.fromEntries(score([trace], findings, labels).map((x) => [x.checker, x]));
  assert.deepEqual([s.loop.precision, s.loop.recall], [1, 0.5]);
  // invented: tool2 matched; tool3's nearest AI step is ai2, which has no label -> false alarm
  assert.deepEqual([s["invented-value"].matched, s["invented-value"].findings, s["invented-value"].recall], [1, 2, 1]);
});

const trail = "data/trail/benchmarking";
test("TRAIL: all label files load into 841 labels in 20 categories", { skip: !existsSync(trail) }, () => {
  const labels = loadTrailLabels(trail);
  assert.equal(new Set(labels.map((l) => l.traceId)).size, 140); // the other 8 traces have no labelled errors
  assert.equal(new Set(labels.map((l) => l.category)).size, 20);
  assert.equal(labels.length, 841);
  assert.ok(!labels.some((l) => ["Formatting Error", "Goal deviation", "Language-Only"].includes(l.category)), "spellings merged");
});
