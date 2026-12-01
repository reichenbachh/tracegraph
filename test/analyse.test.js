import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyse } from "../dist/analyse.js";
import { openDb } from "../dist/db.js";

const freshDb = () => openDb(mkdtempSync(join(tmpdir(), "tg-analyse-")));
const rows = (db, sql) => db.prepare(sql).all().map((r) => ({ ...r }));

// One small OTLP trace: the agent loops on page_down and visits a URL nobody gave it.
const kv = (o) => Object.entries(o).map(([key, v]) => ({ key, value: { stringValue: v } }));
const span = (spanId, t, attrs, extra = {}) => ({ traceId: "trace-1", spanId, name: spanId, startTimeUnixNano: String(1742400000000000000n + BigInt(t) * 1000n), attributes: kv(attrs), ...extra });
const tool = (spanId, t, name, input) => span(spanId, t, { "openinference.span.kind": "TOOL", "tool.name": name, "input.value": input });
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "tg-traces-"));
  writeFileSync(join(dir, "trace.json"), JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [
    span("u", 0, { "openinference.span.kind": "LLM", "llm.input_messages.0.message.role": "user", "llm.input_messages.0.message.content": "Find the paper" }),
    tool("p1", 1, "page_down", "{}"), tool("p2", 2, "page_down", "{}"), tool("p3", 3, "page_down", "{}"),
    tool("v", 4, "visit_page", '{"url":"https://made.up/paper.pdf"}'),
  ] }] }] }));
  writeFileSync(join(dir, "notes.json"), JSON.stringify({ not: "a trace" }));
  return dir;
};

test("analyse: a folder becomes a run, findings and issues in the database", () => {
  const db = freshDb();
  const dir = folder();
  const summary = analyse([dir], db, { now: "2026-12-01T10:00:00Z" });
  assert.deepEqual(summary, { runId: 1, traces: 1, skipped: [join(dir, "notes.json")], findings: 2, issues: 2, newIssues: 2, checkerErrors: [] });
  assert.deepEqual(rows(db, "SELECT detector_id, template, count FROM issues ORDER BY detector_id"), [
    { detector_id: "invented-value", template: "visit_page used {url}, never seen earlier", count: 1 },
    { detector_id: "loop", template: "page_down called {n} times in a row with the same arguments", count: 1 },
  ]);
  assert.equal(rows(db, "SELECT * FROM samples").length, 2);
});

test("analyse: same input twice gives identical findings; second run has no new issues", () => {
  const db = freshDb();
  const dir = folder();
  analyse([dir], db, { now: "2026-12-01T10:00:00Z" });
  const second = analyse([dir], db, { now: "2026-12-08T10:00:00Z" });
  assert.equal(second.newIssues, 0);
  const perRun = (id) => rows(db, `SELECT fingerprint, detector_id, trace_id, step_id, message, evidence FROM findings WHERE run_id = ${id} ORDER BY id`);
  assert.deepEqual(perRun(2), perRun(1));
  assert.deepEqual(rows(db, "SELECT count, first_seen, last_seen FROM issues").map((r) => r.count), [2, 2]);
});

const trail = "data/trail/benchmarking/data";
test("analyse: all of TRAIL, twice, identical", { skip: !existsSync(trail) }, () => {
  const db = freshDb();
  const first = analyse([trail], db);
  assert.deepEqual({ ...first, runId: undefined }, { runId: undefined, traces: 148, skipped: [], findings: 31, issues: 6, newIssues: 6, checkerErrors: [] });
  const second = analyse([trail], db);
  assert.equal(second.newIssues, 0);
  const perRun = (id) => rows(db, `SELECT fingerprint, trace_id, step_id, message, evidence FROM findings WHERE run_id = ${id} ORDER BY id`);
  assert.deepEqual(perRun(2), perRun(1));
});

test("analyse: no traces -> error, nothing saved", () => {
  const db = freshDb();
  const dir = mkdtempSync(join(tmpdir(), "tg-empty-"));
  assert.throws(() => analyse([dir], db), /No traces found/);
  assert.equal(rows(db, "SELECT * FROM runs").length, 0);
});
