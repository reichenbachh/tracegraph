import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { loop } from "../dist/checkers/loop.js";
import { loadTraces } from "../dist/trace.js";

let n = 0;
const tool = (name, args = {}, extra = {}) => ({ id: `s${++n}`, spanId: `s${n}`, kind: "tool", tool: name, args, ...extra });
const ai = (text = "thinking") => ({ id: `s${++n}`, spanId: `s${n}`, kind: "llm", text, toolCalls: [] });
const check = (...steps) => loop.run({ id: "t", steps }, {});

test("3 identical calls in a row are flagged; 2 are not", () => {
  assert.equal(check(tool("search", { q: "x" }), tool("search", { q: "x" })).length, 0);
  const steps = [tool("search", { q: "x" }), tool("search", { q: "x" }), tool("search", { q: "x" })];
  const [f] = check(...steps);
  assert.deepEqual(f, {
    detectorId: "loop", traceId: "t", stepId: steps[1].id,
    message: "search called 3 times in a row with the same arguments",
    evidence: steps.map((s) => s.id), tool: "search",
  });
});

test("AI messages between calls don't break the streak; another tool call does", () => {
  assert.equal(check(tool("a"), ai(), tool("a"), ai(), tool("a")).length, 1);
  assert.equal(check(tool("a"), tool("b"), tool("a"), tool("a")).length, 0);
});

test("same tool with different arguments is not a loop", () => {
  assert.equal(check(tool("search", { q: "1" }), tool("search", { q: "2" }), tool("search", { q: "3" })).length, 0);
});

test("argument key order doesn't matter", () => {
  assert.equal(check(tool("f", { a: 1, b: { c: 2, d: 3 } }), tool("f", { b: { d: 3, c: 2 }, a: 1 }), tool("f", { a: 1, b: { c: 2, d: 3 } })).length, 1);
});

test("a changing result is progress (scrolling, paging), not a loop", () => {
  assert.equal(check(tool("page_down", {}, { result: "page 1" }), tool("page_down", {}, { result: "page 2" }), tool("page_down", {}, { result: "page 3" })).length, 0);
  assert.equal(check(tool("page_down", {}, { result: "end" }), tool("page_down", {}, { result: "end" }), tool("page_down", {}, { result: "end" })).length, 1);
});

test("repeated failing calls say so", () => {
  const [f] = check(tool("page_down", {}, { error: "bad arg" }), tool("page_down", {}, { error: "bad arg" }), tool("page_down", {}, { error: "bad arg" }));
  assert.equal(f.message, "page_down called 3 times in a row with the same arguments, failing every time");
});

test("two separate loops in one trace give two findings", () => {
  assert.equal(check(tool("a"), tool("a"), tool("a"), tool("b"), tool("c"), tool("c"), tool("c"), tool("c")).length, 2);
});

const trail = "data/trail/benchmarking/data";
test("TRAIL: finds the 11 page_down loops", { skip: !existsSync(trail) }, () => {
  const findings = loadTraces([trail]).traces.flatMap((t) => loop.run(t, {}));
  assert.equal(findings.length, 11);
  assert.ok(findings.every((f) => f.tool === "page_down" && f.message.endsWith("failing every time")));
});
