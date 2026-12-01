import { runCheckers, type Config } from "./check.js";
import { checkers } from "./checkers/index.js";
import { saveRun, type Db } from "./db.js";
import { fingerprintOf } from "./group.js";
import { loadTraces } from "./trace.js";

/**
 * The whole pipeline as one function (no CLI): load traces -> run every checker -> save the run,
 * its issues, findings and samples. Returns a summary of what happened.
 */
export function analyse(paths: string[], db: Db, opts: { now?: string; config?: Config } = {}) {
  const { traces, skipped } = loadTraces(paths);
  if (!traces.length) throw new Error(`No traces found in ${paths.join(", ")}`); // nothing saved
  const { findings, errors } = runCheckers(traces, checkers, opts.config);

  const known = new Set(db.prepare("SELECT fingerprint FROM issues").all().map((r) => String(r.fingerprint)));
  const runId = saveRun(db, { startedAt: opts.now ?? new Date().toISOString(), source: paths.join(", "), traceCount: traces.length }, findings, traces);
  const issues = new Set(findings.map(fingerprintOf));

  return {
    runId,
    traces: traces.length,
    skipped,
    findings: findings.length,
    issues: issues.size,
    newIssues: [...issues].filter((fp) => !known.has(fp)).length,
    checkerErrors: errors,
  };
}
