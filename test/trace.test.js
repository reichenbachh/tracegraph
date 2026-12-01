import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadTraces } from "../dist/trace.js";

const dir = () => mkdtempSync(join(tmpdir(), "tg-trace-"));
const write = (d, name, data) => (writeFileSync(join(d, name), typeof data === "string" ? data : JSON.stringify(data)), join(d, name));
const kv = (o) => Object.entries(o).map(([key, v]) => ({ key, value: typeof v === "number" ? { intValue: String(v) } : { stringValue: v } }));
const span = (spanId, parentSpanId, t, attrs, extra = {}) => ({
  traceId: "t1", spanId, parentSpanId, name: spanId, startTimeUnixNano: String(1742400000000000000n + BigInt(t) * 1000n), attributes: kv(attrs), ...extra,
});
const otlp = (spans) => ({ resourceSpans: [{ scopeSpans: [{ spans }] }] });

// agent -> llm (asks for lookupOrder) -> tool -> llm (resends whole history) -> reply
const refundTrace = otlp([
  span("llm2", "agent", 30, {
    "openinference.span.kind": "LLM",
    "llm.input_messages.0.message.role": "system", "llm.input_messages.0.message.content": "Be helpful",
    "llm.input_messages.1.message.role": "user", "llm.input_messages.1.message.content": "Refund ORD-1",
    "llm.input_messages.2.message.role": "assistant", "llm.input_messages.2.message.content": "Looking it up",
    "llm.input_messages.3.message.role": "tool", "llm.input_messages.3.message.content": "{\"status\":\"shipped\"}",
    "llm.output_messages.0.message.role": "assistant", "llm.output_messages.0.message.content": "Refunded",
  }),
  span("agent", "", 0, { "openinference.span.kind": "AGENT" }),
  span("tool1", "agent", 20, {
    "openinference.span.kind": "TOOL", "tool.name": "lookupOrder",
    "input.value": "{\"orderId\":\"ORD-1\"}", "output.value": "{\"status\":\"shipped\"}",
  }),
  span("llm1", "agent", 10, {
    "openinference.span.kind": "LLM", "llm.model_name": "gpt-x",
    "llm.input_messages.0.message.role": "system", "llm.input_messages.0.message.content": "Be helpful",
    "llm.input_messages.1.message.role": "user", "llm.input_messages.1.message.content": "Refund ORD-1",
    "llm.output_messages.0.message.role": "assistant", "llm.output_messages.0.message.content": "Looking it up",
    "llm.output_messages.0.message.tool_calls.0.tool_call.function.name": "lookupOrder",
    "llm.output_messages.0.message.tool_calls.0.tool_call.function.arguments": "{\"orderId\":\"ORD-1\"}",
  }),
]);

test("OTLP: ordered steps, history de-duplicated, args and results parsed", () => {
  const { traces } = loadTraces([write(dir(), "a.json", refundTrace)]);
  assert.equal(traces.length, 1);
  const s = traces[0].steps;
  assert.deepEqual(s.map((x) => `${x.kind}:${x.role ?? x.tool ?? x.text}`), [
    "message:system", "message:user", "llm:Looking it up", "tool:lookupOrder", "message:tool", "llm:Refunded",
  ]);
  assert.deepEqual(s[2].toolCalls, [{ name: "lookupOrder", args: { orderId: "ORD-1" } }]);
  assert.equal(s[2].model, "gpt-x");
  assert.deepEqual(s[3].args, { orderId: "ORD-1" });
  assert.deepEqual(s[3].result, { status: "shipped" });
  assert.equal(s[4].spanId, "llm2"); // a message points at the LLM call that first received it
});

test("same trace loaded twice, or split across files, counts once", () => {
  const d = dir();
  const f = write(d, "a.json", refundTrace);
  const half = otlp(refundTrace.resourceSpans[0].scopeSpans[0].spans.slice(0, 2));
  const { traces } = loadTraces([f, f, write(d, "b.jsonl", JSON.stringify(half) + "\n" + JSON.stringify(half))]);
  assert.equal(traces.length, 1);
  assert.equal(traces[0].steps.length, 6);
});

test("errors reported once, at the deepest failing span", () => {
  const err = (message) => ({ status: { code: 2, message } });
  const { traces } = loadTraces([write(dir(), "e.json", otlp([
    span("step1", "", 0, { "openinference.span.kind": "CHAIN" }, err("wrapped: tool broke")),
    span("tool1", "step1", 1, { "openinference.span.kind": "TOOL", "tool.name": "pageDown", "input.value": "{}" }, err("tool broke")),
    span("step2", "", 2, { "openinference.span.kind": "CHAIN" }, err("code failed")),
    span("llm1", "step2", 3, { "openinference.span.kind": "LLM", "llm.output_messages.0.message.content": "x" }),
  ]))]);
  const errs = traces[0].steps.filter((x) => x.error);
  assert.deepEqual(errs.map((x) => [x.kind, x.error]), [["tool", "tool broke"], ["span", "code failed"]]);
  assert.equal(traces[0].steps.at(-1).name, "step2"); // wrapper error comes after its children
});

test("Patronus/TRAIL export format with nested child_spans", () => {
  const p = (span_id, parent_span_id, ts, span_attributes, child_spans = [], status_code = "Ok") => ({
    trace_id: "t2", span_id, parent_span_id, span_name: span_id, timestamp: ts, status_code, status_message: "",
    span_attributes, events: [], child_spans,
  });
  const { traces } = loadTraces([write(dir(), "p.json", { trace_id: "t2", spans: [
    p("root", null, "2025-03-19T16:40:46.000002Z", {}, [
      p("b", "root", "2025-03-19T16:40:46.000002Z", { "openinference.span.kind": "TOOL", "tool.name": "second" }),
      p("a", "root", "2025-03-19T16:40:46.000001Z", { "openinference.span.kind": "TOOL", "tool.name": "first" }),
    ]),
  ] })]);
  assert.deepEqual(traces[0].steps.map((s) => s.tool), ["first", "second"]); // microsecond ordering kept
});

test("unrecognised JSON files are skipped, not fatal", () => {
  const d = dir();
  write(d, "package.json", { name: "x" });
  write(d, "a.json", refundTrace);
  const { traces, skipped } = loadTraces([d]);
  assert.equal(traces.length, 1);
  assert.deepEqual(skipped, [join(d, "package.json")]);
});

const trail = "data/trail/benchmarking/data";
test("loads all of TRAIL (run scripts/download-trail.sh first)", { skip: !existsSync(trail) }, () => {
  const { traces, skipped } = loadTraces([trail]);
  assert.equal(traces.length, 148);
  assert.deepEqual(skipped, []);
  for (const t of traces) {
    const texts = t.steps.filter((s) => s.kind === "message").map((s) => s.text);
    assert.equal(new Set(texts).size, texts.length, `repeated message in ${t.id}`);
    assert.ok(t.steps.some((s) => s.kind === "llm"), `no llm steps in ${t.id}`);
  }
});
