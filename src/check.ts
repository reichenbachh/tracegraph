import type { Trace } from "./trace.js";

/** One problem a checker spotted in one trace (SPEC 6.1). Grouping adds the fingerprint later. */
export interface Finding {
  detectorId: string;
  traceId: string;
  stepId: string;      // the step to highlight
  message: string;     // "page_down called 4 times in a row with the same arguments"
  evidence: string[];  // step IDs that support the finding
  tool?: string;       // tool involved, used for grouping
}

/** How much to trust a checker: exact = code checks recorded facts; pattern = phrase lists; model = ML. */
export type CheckerKind = "exact" | "pattern" | "model";

export interface Checker {
  id: string;
  kind: CheckerKind;
  run(trace: Trace, config: Config): Finding[];
}

/** Grows with the config file (cycle 2). For now: which checkers are switched off. */
export interface Config {
  disabled?: string[];
}

export interface CheckerError { detectorId: string; traceId: string; message: string }

/**
 * Runs every enabled checker on every trace.
 * Findings are sorted by trace ID, then step position, then checker ID, so output is identical every run.
 * A checker that throws on a trace is recorded in `errors` and skipped for that trace only.
 */
export function runCheckers(traces: Trace[], checkers: Checker[], config: Config = {}) {
  const enabled = checkers.filter((c) => !config.disabled?.includes(c.id));
  const findings: Finding[] = [];
  const errors: CheckerError[] = [];

  for (const trace of [...traces].sort((a, b) => cmp(a.id, b.id))) {
    const position = new Map(trace.steps.map((s, i) => [s.id, i]));
    const mine: Finding[] = [];
    for (const c of enabled) {
      try {
        mine.push(...c.run(trace, config));
      } catch (e) {
        errors.push({ detectorId: c.id, traceId: trace.id, message: e instanceof Error ? e.message : String(e) });
      }
    }
    // stable sort keeps a checker's own order for findings on the same step
    mine.sort((a, b) => (position.get(a.stepId) ?? -1) - (position.get(b.stepId) ?? -1) || cmp(a.detectorId, b.detectorId));
    findings.push(...mine);
  }
  return { findings, errors };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
