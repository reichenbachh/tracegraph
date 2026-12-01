import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { openDb, saveRun } from "../dist/db.js";

test("creates .tracegraph/db.sqlite with all tables, idempotently", () => {
  const cwd = mkdtempSync(join(tmpdir(), "tg-"));
  openDb(cwd).close();
  assert.ok(existsSync(join(cwd, ".tracegraph", "db.sqlite")));
  const db = openDb(cwd); // second open must not fail
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(tables, ["findings", "issues", "runs", "samples"]);
  assert.throws(() => db.prepare("INSERT INTO issues VALUES ('f','d','t',0,'x','x','bogus')").run(), /CHECK/);
  db.close();
});

test("loading db prints no ExperimentalWarning", () => {
  const r = spawnSync(process.execPath, ["-e", "import('./dist/db.js')"], { encoding: "utf8" });
  assert.equal(r.stderr, "");
});

// ---- saveRun (8.3)
const finding = (traceId, url, extra = {}) => ({
  detectorId: "invented-value", traceId, stepId: `${traceId}-s1`, tool: "visit_page",
  message: `visit_page used ${url}, never seen earlier`, evidence: [], ...extra,
});
const loopFinding = (traceId) => ({
  detectorId: "loop", traceId, stepId: `${traceId}-s2`, tool: "page_down",
  message: "page_down called 3 times in a row with the same arguments", evidence: ["a", "b", "c"],
});
const freshDb = () => openDb(mkdtempSync(join(tmpdir(), "tg-run-")));
const issues = (db) => db.prepare("SELECT detector_id, template, count, first_seen, last_seen, label FROM issues ORDER BY count DESC, detector_id").all();

test("saveRun: one run, findings grouped into issues by fingerprint", () => {
  const db = freshDb();
  const runId = saveRun(db, { startedAt: "2026-12-01T10:00:00Z", source: "./traces", traceCount: 3 },
    [finding("t1", "https://a.com/1"), finding("t2", "https://b.com/2"), loopFinding("t3")]);
  assert.equal(runId, 1);
  assert.deepEqual(db.prepare("SELECT id, started_at, source, trace_count FROM runs").all().map((r) => ({ ...r })),
    [{ id: 1, started_at: "2026-12-01T10:00:00Z", source: "./traces", trace_count: 3 }]);
  assert.deepEqual(issues(db).map((i) => ({ ...i })), [
    { detector_id: "invented-value", template: "visit_page used {url}, never seen earlier", count: 2, first_seen: "2026-12-01T10:00:00Z", last_seen: "2026-12-01T10:00:00Z", label: "unreviewed" },
    { detector_id: "loop", template: "page_down called {n} times in a row with the same arguments", count: 1, first_seen: "2026-12-01T10:00:00Z", last_seen: "2026-12-01T10:00:00Z", label: "unreviewed" },
  ]);
  const rows = db.prepare("SELECT run_id, trace_id, message, evidence FROM findings ORDER BY id").all();
  assert.equal(rows.length, 3);
  assert.deepEqual({ ...rows[2] }, { run_id: 1, trace_id: "t3", message: "page_down called 3 times in a row with the same arguments", evidence: '["a","b","c"]' });
});

test("saveRun: second run adds to counts and moves last seen; first seen and labels kept", () => {
  const db = freshDb();
  saveRun(db, { startedAt: "2026-12-01T10:00:00Z", source: "x", traceCount: 1 }, [finding("t1", "https://a.com/1")]);
  db.prepare("UPDATE issues SET label = 'real'").run();
  saveRun(db, { startedAt: "2026-12-08T10:00:00Z", source: "x", traceCount: 2 }, [finding("t5", "https://c.com/3"), finding("t6", "https://d.com/4")]);
  assert.deepEqual({ ...issues(db)[0] }, {
    detector_id: "invented-value", template: "visit_page used {url}, never seen earlier",
    count: 3, first_seen: "2026-12-01T10:00:00Z", last_seen: "2026-12-08T10:00:00Z", label: "real",
  });
  assert.deepEqual(db.prepare("SELECT run_id, COUNT(*) AS n FROM findings GROUP BY run_id").all().map((r) => ({ ...r })), [{ run_id: 1, n: 1 }, { run_id: 2, n: 2 }]);
});

test("saveRun: all or nothing, a failure leaves the database unchanged", () => {
  const db = freshDb();
  saveRun(db, { startedAt: "2026-12-01T10:00:00Z", source: "x", traceCount: 1 }, [finding("t1", "https://a.com/1")]);
  const before = { runs: db.prepare("SELECT * FROM runs").all(), issues: issues(db), findings: db.prepare("SELECT * FROM findings").all() };
  assert.throws(() => saveRun(db, { startedAt: "2026-12-02T10:00:00Z", source: "x", traceCount: 2 },
    [finding("t2", "https://b.com/2"), finding(null, "https://c.com/3")])); // second finding breaks (no trace ID)
  assert.deepEqual({ runs: db.prepare("SELECT * FROM runs").all(), issues: issues(db), findings: db.prepare("SELECT * FROM findings").all() }, before);
});

// ---- samples saved with the run (8.4)
const tinyTrace = (id) => ({ id, steps: [
  { id: `${id}-s0`, kind: "message", role: "user", text: "task" },
  { id: `${id}-s1`, kind: "tool", tool: "visit_page", args: { url: "https://a.com/1" } },
] });

test("saveRun with traces: at most 3 samples per issue, kept across runs, small", () => {
  const db = freshDb();
  const ids = ["t1", "t2", "t3", "t4", "t5"];
  saveRun(db, { startedAt: "2026-12-01T10:00:00Z", source: "x", traceCount: 5 }, ids.map((t) => finding(t, "https://a.com/1")), ids.map(tinyTrace));
  const rows = () => db.prepare("SELECT fingerprint, trace_id, steps FROM samples ORDER BY trace_id").all();
  assert.deepEqual(rows().map((r) => r.trace_id), ["t1", "t2", "t3"]);
  const sample = JSON.parse(rows()[0].steps);
  assert.deepEqual(sample.highlight, ["t1-s1"]);
  assert.equal(sample.steps.length, 2);
  saveRun(db, { startedAt: "2026-12-08T10:00:00Z", source: "x", traceCount: 1 }, [finding("t9", "https://a.com/1")], [tinyTrace("t9")]);
  assert.deepEqual(rows().map((r) => r.trace_id), ["t1", "t2", "t3"]); // already full: unchanged
});

test("saveRun without traces saves no samples", () => {
  const db = freshDb();
  saveRun(db, { startedAt: "2026-12-01T10:00:00Z", source: "x", traceCount: 1 }, [finding("t1", "https://a.com/1")]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM samples").get().n, 0);
});
