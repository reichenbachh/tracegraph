import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Finding } from "./check.js";
import { fingerprintOf, sampleOf, templateOf, type Sample } from "./group.js";
import type { Trace } from "./trace.js";

// node:sqlite is unflagged from Node 22.13 but still emits an ExperimentalWarning on load.
// Filter just that one, then load it via require so the filter runs first (static imports are hoisted).
const emit = process.emitWarning;
process.emitWarning = ((w: string | Error, ...rest: any[]) => {
  if (String(typeof w === "string" ? w : w.message).includes("SQLite")) return;
  return (emit as any).call(process, w, ...rest);
}) as typeof process.emitWarning;
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

const schema = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS runs (
  id          INTEGER PRIMARY KEY,
  started_at  TEXT    NOT NULL,
  source      TEXT    NOT NULL,
  trace_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS issues (
  fingerprint TEXT    PRIMARY KEY,
  detector_id TEXT    NOT NULL,
  template    TEXT    NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  first_seen  TEXT    NOT NULL,
  last_seen   TEXT    NOT NULL,
  label       TEXT    NOT NULL DEFAULT 'unreviewed' CHECK (label IN ('unreviewed', 'real', 'noise'))
);
CREATE TABLE IF NOT EXISTS findings (
  id          INTEGER PRIMARY KEY,
  run_id      INTEGER NOT NULL REFERENCES runs(id),
  fingerprint TEXT    NOT NULL REFERENCES issues(fingerprint),
  detector_id TEXT    NOT NULL,
  trace_id    TEXT    NOT NULL,
  step_id     TEXT    NOT NULL,
  message     TEXT    NOT NULL,
  evidence    TEXT    NOT NULL -- JSON array of step IDs
);
CREATE INDEX IF NOT EXISTS findings_by_run ON findings(run_id, fingerprint);
CREATE TABLE IF NOT EXISTS samples (
  fingerprint TEXT NOT NULL REFERENCES issues(fingerprint),
  trace_id    TEXT NOT NULL,
  steps       TEXT NOT NULL, -- JSON: minimal step data to draw the report timeline
  PRIMARY KEY (fingerprint, trace_id)
);
`;

/** Opens (creating if needed) <cwd>/.tracegraph/db.sqlite with the schema applied. */
export function openDb(cwd = process.cwd()) {
  const dir = join(cwd, ".tracegraph");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "db.sqlite"));
  db.exec(schema);
  return db;
}

export type Db = ReturnType<typeof openDb>;
export interface RunInfo { startedAt: string; source: string; traceCount: number }

/**
 * Saves one analyze run, all or nothing (one transaction):
 *   1. a row in runs
 *   2. each kind of mistake (fingerprint) in issues: new -> added with first/last seen = this run;
 *      existing -> count goes up, last seen moves; first seen and label are never touched
 *   3. every finding in findings, linked to the run and its issue
 *   4. if traces are given: a trimmed sample trace per issue, until it has MAX_SAMPLES (existing ones are kept)
 * Returns the new run's ID.
 */
export function saveRun(db: Db, run: RunInfo, findings: Finding[], traces: Trace[] = []): number {
  db.exec("BEGIN");
  try {
    const runId = Number(db.prepare("INSERT INTO runs (started_at, source, trace_count) VALUES (?, ?, ?)")
      .run(run.startedAt, run.source, run.traceCount).lastInsertRowid);

    const kinds = new Map<string, { f: Finding; n: number }>();
    for (const f of findings) {
      const fp = fingerprintOf(f);
      const k = kinds.get(fp);
      k ? k.n++ : kinds.set(fp, { f, n: 1 });
    }
    const upsertIssue = db.prepare(`
      INSERT INTO issues (fingerprint, detector_id, template, count, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (fingerprint) DO UPDATE SET count = count + excluded.count, last_seen = excluded.last_seen`);
    for (const [fp, { f, n }] of kinds) upsertIssue.run(fp, f.detectorId, templateOf(f.message), n, run.startedAt, run.startedAt);

    const insertFinding = db.prepare(`
      INSERT INTO findings (run_id, fingerprint, detector_id, trace_id, step_id, message, evidence) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const f of findings)
      insertFinding.run(runId, fingerprintOf(f), f.detectorId, f.traceId, f.stepId, f.message, JSON.stringify(f.evidence));

    if (traces.length) saveSamples(db, findings, traces);

    db.exec("COMMIT");
    return runId;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

const MAX_SAMPLES = 3; // ponytail: first 3 traces seen are kept forever; refresh them if old samples go stale

/** Adds sample traces to issues that have fewer than MAX_SAMPLES. Call inside saveRun's transaction. */
function saveSamples(db: Db, findings: Finding[], traces: Trace[]) {
  const byId = new Map(traces.map((t) => [t.id, t]));
  const groups = new Map<string, Map<string, Finding[]>>(); // fingerprint -> trace ID -> findings
  for (const f of findings) {
    const fp = fingerprintOf(f);
    if (!groups.has(fp)) groups.set(fp, new Map());
    const g = groups.get(fp)!;
    g.set(f.traceId, [...(g.get(f.traceId) ?? []), f]);
  }
  const count = db.prepare("SELECT COUNT(*) AS n FROM samples WHERE fingerprint = ?");
  const insert = db.prepare("INSERT OR IGNORE INTO samples (fingerprint, trace_id, steps) VALUES (?, ?, ?)");
  for (const [fp, byTrace] of groups) {
    let have = Number((count.get(fp) as { n: number }).n);
    for (const [traceId, fs] of byTrace) {
      if (have >= MAX_SAMPLES) break;
      const trace = byId.get(traceId);
      if (trace && insert.run(fp, traceId, JSON.stringify(sampleOf(trace, fs))).changes) have++;
    }
  }
}


export interface IssueView {
  fingerprint: string;
  detector_id: string;
  template: string;
  count: number;
  first_seen: string;
  last_seen: string;
  label: string;
  example: string;    // the most recent real message for this issue
  samples: Sample[];
}

/**
 * Issues ranked by count (default) or by most recently seen, each with an example message and its samples.
 * The one data source for `issues`, `browse` and `dashboard`.
 */
export function readIssues(db: Db, sort: "count" | "recent" = "count"): IssueView[] {
  const order = sort === "recent" ? "last_seen DESC, count DESC" : "count DESC, last_seen DESC";
  const example = db.prepare("SELECT message FROM findings WHERE fingerprint = ? ORDER BY id DESC LIMIT 1");
  const samples = db.prepare("SELECT steps FROM samples WHERE fingerprint = ? ORDER BY trace_id");
  return db.prepare(`SELECT fingerprint, detector_id, template, count, first_seen, last_seen, label FROM issues ORDER BY ${order}, fingerprint`)
    .all().map((r: any) => ({
      ...r,
      example: String((example.get(r.fingerprint) as any)?.message ?? r.template),
      samples: samples.all(r.fingerprint).map((s: any) => JSON.parse(s.steps) as Sample),
    }));
}

/** The most recent run, or undefined if nothing has been analysed yet. */
export function latestRun(db: Db) {
  const r = db.prepare(`SELECT r.id, r.started_at, r.source, r.trace_count, COUNT(f.id) AS findings
    FROM runs r LEFT JOIN findings f ON f.run_id = r.id GROUP BY r.id ORDER BY r.id DESC LIMIT 1`).get() as any;
  return r ? { id: Number(r.id), startedAt: String(r.started_at), source: String(r.source), traces: Number(r.trace_count), findings: Number(r.findings) } : undefined;
}
