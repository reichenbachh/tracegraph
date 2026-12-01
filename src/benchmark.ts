// TRAIL benchmark: load TRAIL's human labels and score findings against them. Not part of the CLI.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "./check.js";
import type { Trace } from "./trace.js";

export interface Label { traceId: string; category: string; location: string; impact: string; description?: string }

/** Which TRAIL categories each checker is meant to catch (used for recall). */
export const TARGETS: Record<string, string[]> = {
  loop: ["Resource Abuse"],
  "invented-value": ["Resource Not Found"],
};

/** Canonical form of a category: TRAIL spells them inconsistently ("Formatting Error(s)", "Instruction non complience"). */
const categoryKey = (c: string) =>
  c.toLowerCase().replace("complience", "compliance").replace(/[^a-z]/g, "").replace(/(errors?|failures?)$/, "").replace(/s$/, "");

/**
 * Reads every processed_annotations_* file under `dir`. Tolerates the trailing commas some contain,
 * and maps every category spelling to its most common form.
 */
export function loadTrailLabels(dir: string): Label[] {
  const raw: Label[] = [];
  for (const sub of readdirSync(dir).filter((d) => d.startsWith("processed_annotations_")).sort())
    for (const f of readdirSync(join(dir, sub)).filter((f) => f.endsWith(".json")).sort()) {
      const doc = JSON.parse(readFileSync(join(dir, sub, f), "utf8").replace(/,\s*([\]}])/g, "$1"));
      for (const e of doc.errors ?? [])
        raw.push({ traceId: doc.trace_id, category: String(e.category).trim(), location: String(e.location), impact: String(e.impact ?? ""), description: String(e.description ?? "") });
    }
  const spellings = new Map<string, Map<string, number>>();
  for (const l of raw) {
    const k = categoryKey(l.category);
    if (!spellings.has(k)) spellings.set(k, new Map());
    spellings.get(k)!.set(l.category, (spellings.get(k)!.get(l.category) ?? 0) + 1);
  }
  const canonical = new Map([...spellings].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0]]));
  return raw.map((l) => ({ ...l, category: canonical.get(categoryKey(l.category))! }));
}

/**
 * Spans a finding "points at": its step, its evidence, their parent spans, and the AI step that asked for each
 * flagged tool call. TRAIL usually labels the AI step that decided the call, not the tool span itself.
 */
function spansOf(f: Finding, trace: Trace): Set<string> {
  const pos = new Map(trace.steps.map((s, i) => [s.id, i]));
  const out = new Set<string>();
  for (const id of [f.stepId, ...f.evidence]) {
    const i = pos.get(id);
    if (i === undefined) continue;
    const step = trace.steps[i];
    out.add(step.spanId);
    if (step.parentId) out.add(step.parentId);
    for (let j = i - 1; j >= 0; j--) if (trace.steps[j].kind === "llm") { out.add(trace.steps[j].spanId); break; }
  }
  return out;
}

export interface CheckerScore {
  checker: string; findings: number; matched: number; precision: number;
  targets: string[]; targetLabels: number; caught: number; recall: number;
  falseAlarms: Finding[]; misses: Label[];
}

/**
 * Precision: share of a checker's findings that point at a span TRAIL labelled (any category).
 * Recall: share of TRAIL labels in the checker's target categories that some finding points at.
 */
export function score(traces: Trace[], findings: Finding[], labels: Label[]): CheckerScore[] {
  const byTrace = new Map(traces.map((t) => [t.id, t]));
  const labelsIn = (traceId: string) => labels.filter((l) => l.traceId === traceId);
  return Object.keys(TARGETS).map((checker) => {
    const mine = findings.filter((f) => f.detectorId === checker);
    const pointed = mine.map((f) => ({ f, spans: byTrace.has(f.traceId) ? spansOf(f, byTrace.get(f.traceId)!) : new Set<string>() }));
    const falseAlarms = pointed.filter(({ f, spans }) => !labelsIn(f.traceId).some((l) => spans.has(l.location))).map((x) => x.f);
    const targetLabels = labels.filter((l) => TARGETS[checker].includes(l.category));
    const misses = targetLabels.filter((l) => !pointed.some(({ f, spans }) => f.traceId === l.traceId && spans.has(l.location)));
    const matched = mine.length - falseAlarms.length, caught = targetLabels.length - misses.length;
    return {
      checker, findings: mine.length, matched, precision: mine.length ? matched / mine.length : 0,
      targets: TARGETS[checker], targetLabels: targetLabels.length, caught, recall: targetLabels.length ? caught / targetLabels.length : 0,
      falseAlarms, misses,
    };
  });
}

/**
 * The whole picture against TRAIL's answer key: how many human-marked errors were caught, how many traces flagged,
 * how many findings sit on a human-marked step, and the same broken down by kind of error.
 */
export function overview(traces: Trace[], findings: Finding[], labels: Label[]) {
  const byTrace = new Map(traces.map((t) => [t.id, t]));
  const pointed = findings.map((f) => ({ f, spans: byTrace.has(f.traceId) ? spansOf(f, byTrace.get(f.traceId)!) : new Set<string>() }));
  const caughtBy = (l: Label) => pointed.filter(({ f, spans }) => f.traceId === l.traceId && spans.has(l.location)).map(({ f }) => f.detectorId);
  const caught = labels.filter((l) => caughtBy(l).length);
  const onMarkedStep = pointed.filter(({ f, spans }) => labels.some((l) => l.traceId === f.traceId && spans.has(l.location))).length;
  const tracesWithErrors = new Set(labels.map((l) => l.traceId));
  const categories = [...new Set(labels.map((l) => l.category))].map((category) => {
    const ls = labels.filter((l) => l.category === category);
    const checkers = Object.keys(TARGETS).filter((c) => TARGETS[c].includes(category));
    return { category, marked: ls.length, caught: ls.filter((l) => caughtBy(l).length).length, checkers };
  }).sort((a, b) => b.marked - a.marked);
  return {
    errors: labels.length, caught: caught.length,
    tracesWithErrors: tracesWithErrors.size,
    tracesFlagged: new Set(findings.map((f) => f.traceId).filter((t) => tracesWithErrors.has(t))).size,
    findings: findings.length, onMarkedStep, categories,
  };
}
