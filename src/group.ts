// Grouping findings into issues (SPEC 6.2): template -> fingerprint -> issue.
import { createHash } from "node:crypto";
import type { Finding } from "./check.js";
import type { Trace } from "./trace.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z]{2,}[-_]?\d{2,}$/i;                 // ORD-123, INV_0042, item001 (same shape the extractor uses)
const FILE = /^([^\s]*\/[^\s]*\.[a-z0-9]{1,8}|[^\s\/]+\.[a-z0-9]{2,8})$/i; // data/x.jsonld, report.pdf (not "e.g")
const NUMBER = /^-?\d+(\.\d+)?%?$/;

/**
 * Replaces the specific values in a finding message with placeholders, so repeats of the same mistake
 * read the same: "visit_page used https://x.com/a, never seen earlier" -> "visit_page used {url}, never seen earlier".
 * Works word by word (values never contain spaces); trailing punctuation is kept outside the placeholder.
 */
export function templateOf(message: string): string {
  return message.split(/(\s+)/).map((word) => {
    const [, core, punct] = /^(.*?)([.,;:!?)]*)$/.exec(word)!;
    const p = placeholder(core);
    return p ? p + punct : word;
  }).join("");
}

function placeholder(w: string): string | undefined {
  if (!w) return;
  if (/^(https?|ftp):\/\//i.test(w)) return "{url}";
  if (UUID.test(w) || CODE.test(w)) return "{id}";
  if (NUMBER.test(w)) return "{n}";
  if (FILE.test(w)) return "{path}";
}

/**
 * Short, stable ID for one kind of mistake: first 12 hex characters of SHA-256 over checker ID, tool and template.
 * Parts are joined with a NUL character so ("a", "bc") and ("ab", "c") can't produce the same input.
 */
export function fingerprint(detectorId: string, tool: string, template: string): string {
  return createHash("sha256").update([detectorId, tool, template].join("\0")).digest("hex").slice(0, 12);
}

/** The fingerprint of a finding (template made from its message). */
export const fingerprintOf = (f: Finding) => fingerprint(f.detectorId, f.tool ?? "", templateOf(f.message));

/** A trimmed step: just enough to draw one row of the report timeline. */
export interface SampleStep {
  position: number; // 1-based, in the full trace
  id: string;
  kind: string;
  label: string;    // role, model, tool or span name
  text?: string;
  args?: string;
  result?: string;
  error?: string;
}
/** A trimmed copy of one trace for one issue: steps near the flagged ones, gaps marked. */
export interface Sample {
  traceId: string;
  highlight: string[]; // the flagged steps
  evidence: string[];
  steps: (SampleStep | { skipped: number })[];
}

const SAMPLE_CONTEXT = 3; // steps kept either side of a flagged or evidence step
const SAMPLE_TEXT = 200;  // characters kept per field

/**
 * Builds the sample for one trace from the findings of one issue in it. Never the full raw trace:
 * only steps within SAMPLE_CONTEXT of a flagged or evidence step (plus the first step, so the task shows),
 * every field cut to SAMPLE_TEXT characters, skipped stretches marked as { skipped: n }.
 */
export function sampleOf(trace: Trace, findings: Finding[]): Sample {
  const position = new Map(trace.steps.map((s, i) => [s.id, i]));
  const highlight = [...new Set(findings.map((f) => f.stepId))];
  const evidence = [...new Set(findings.flatMap((f) => f.evidence))];
  const keep = new Set<number>([0]);
  for (const id of [...highlight, ...evidence]) {
    const p = position.get(id);
    if (p === undefined) continue;
    for (let i = Math.max(0, p - SAMPLE_CONTEXT); i <= Math.min(trace.steps.length - 1, p + SAMPLE_CONTEXT); i++) keep.add(i);
  }
  const steps: Sample["steps"] = [];
  let last = -1;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (i > last + 1) steps.push({ skipped: i - last - 1 });
    steps.push(trimStep(trace.steps[i], i + 1));
    last = i;
  }
  if (last < trace.steps.length - 1) steps.push({ skipped: trace.steps.length - 1 - last });
  return { traceId: trace.id, highlight, evidence, steps };
}

function trimStep(s: Trace["steps"][number], position: number): SampleStep {
  const out: SampleStep = { position, id: s.id, kind: s.kind, label: "" };
  if (s.kind === "message") Object.assign(out, { label: s.role, text: cut(s.text) });
  // an AI step with no text usually just asks for a tool call: show that instead of nothing
  if (s.kind === "llm") Object.assign(out, { label: s.model ?? "", text: cut(s.text || s.toolCalls.map((c) => `calls ${c.name}(${JSON.stringify(c.args)})`).join("; ")) });
  if (s.kind === "tool") Object.assign(out, { label: s.tool, args: cut(s.args), ...(s.result !== undefined && { result: cut(s.result) }) });
  if (s.kind === "span") out.label = s.name;
  if (s.error) out.error = cut(s.error);
  return out;
}

const cut = (v: unknown) => {
  const t = typeof v === "string" ? v : JSON.stringify(v) ?? "";
  return t.length > SAMPLE_TEXT ? t.slice(0, SAMPLE_TEXT) + "…" : t;
};
