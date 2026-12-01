import { OpenInferenceSpanKind, SemanticConventions as SC } from "@arizeai/openinference-semantic-conventions";
import { readSpans, type Attrs, type RawSpan } from "./read.js";

interface Base {
  id: string;        // unique within the trace
  spanId: string;    // span to highlight; TRAIL labels point at span IDs
  parentId?: string; // parent span
  error?: string;
}
export type Step = Base & (
  | { kind: "message"; role: string; text: string }                                  // new input given to the model
  | { kind: "llm"; model?: string; text: string; toolCalls: { name: string; args: unknown }[] }
  | { kind: "tool"; tool: string; args: unknown; result?: unknown }
  | { kind: "span"; name: string }                                                    // other span, only kept when it failed
);
export interface Trace { id: string; steps: Step[] }

/** Load files/folders and normalise every trace. Traces sorted by ID so output is deterministic. */
export function loadTraces(paths: string[]) {
  const { traces, skipped } = readSpans(paths);
  return {
    traces: [...traces].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, spans]) => normalise(id, spans)),
    skipped,
  };
}

/**
 * Turns a trace's spans (OpenInference attributes) into ordered steps.
 * Order: depth-first through the span tree, siblings by start time.
 * Every LLM call repeats the conversation so far; only text not seen before becomes a message step,
 * placed just before the LLM call that first received it. Matching is on text alone because frameworks
 * relabel roles (smolagents resends "tool-call" text as "user"). Assistant-role inputs are skipped: they
 * are the model's own earlier replies (often rewritten), already recorded as llm steps.
 * Errors are reported at the deepest failing span; a wrapper's error is kept only if nothing inside failed.
 */
export function normalise(id: string, spans: RawSpan[]): Trace {
  const ids = new Set(spans.map((s) => s.spanId));
  const children = new Map<string | undefined, RawSpan[]>();
  for (const s of spans) {
    const parent = s.parentId && ids.has(s.parentId) ? s.parentId : undefined; // orphans become roots
    children.set(parent, [...(children.get(parent) ?? []), s]);
  }
  for (const list of children.values()) list.sort((a, b) => a.start - b.start);

  const steps: Step[] = [];
  const seen = new Set<string>();
  const walk = (s: RawSpan): boolean => { // returns whether anything in this subtree failed
    const own = toSteps(s, seen);
    steps.push(...own);
    let failed = own.some((x) => x.error);
    for (const c of children.get(s.spanId) ?? []) failed = walk(c) || failed;
    if (!own.length && s.status === "error" && !failed) {
      steps.push({ id: s.spanId, spanId: s.spanId, parentId: s.parentId, error: errorText(s), kind: "span", name: s.name });
    }
    return failed || s.status === "error";
  };
  for (const root of children.get(undefined) ?? []) walk(root);
  return { id, steps };
}

function toSteps(s: RawSpan, seen: Set<string>): Step[] {
  const a = s.attributes;
  const base = { spanId: s.spanId, parentId: s.parentId, ...(s.status === "error" && { error: errorText(s) }) };

  switch (a[SC.OPENINFERENCE_SPAN_KIND]) {
    case OpenInferenceSpanKind.LLM: {
      const out: Step[] = [];
      list(a, SC.LLM_INPUT_MESSAGES).forEach((m, i) => {
        const role = String(m[SC.MESSAGE_ROLE] || "unknown"), text = messageText(m);
        if (role === "assistant" || seen.has(text)) return;
        seen.add(text);
        out.push({ id: `${s.spanId}#in${i}`, spanId: s.spanId, parentId: s.parentId, kind: "message", role, text });
      });
      const replies = list(a, SC.LLM_OUTPUT_MESSAGES);
      out.push({
        ...base, id: s.spanId, kind: "llm",
        model: a[SC.LLM_MODEL_NAME] as string | undefined,
        text: replies.map(messageText).filter(Boolean).join("\n"),
        toolCalls: replies.flatMap((m) => list(m, SC.MESSAGE_TOOL_CALLS)).map((c) => ({
          name: String(c[SC.TOOL_CALL_FUNCTION_NAME] ?? ""),
          args: maybeJson(c[SC.TOOL_CALL_FUNCTION_ARGUMENTS_JSON]),
        })),
      });
      return out;
    }
    case OpenInferenceSpanKind.TOOL:
      return [{
        ...base, id: s.spanId, kind: "tool",
        tool: String(a[SC.TOOL_NAME] ?? s.name),
        args: maybeJson(a[SC.INPUT_VALUE]),
        ...(a[SC.OUTPUT_VALUE] !== undefined && { result: maybeJson(a[SC.OUTPUT_VALUE]) }),
      }];
    default: // agent/chain/other wrappers: no step of their own; failures handled in normalise()
      return [];
  }
}

/** Reads OpenInference's flattened lists: "prefix.0.x", "prefix.1.x" -> [{x}, {x}]. */
function list(a: Attrs, prefix: string): Attrs[] {
  const out: Attrs[] = [];
  const head = prefix + ".";
  for (const [k, v] of Object.entries(a)) {
    if (!k.startsWith(head)) continue;
    const rest = k.slice(head.length), dot = rest.indexOf(".");
    const i = Number(rest.slice(0, dot));
    if (dot < 0 || !Number.isInteger(i)) continue;
    (out[i] ??= {})[rest.slice(dot + 1)] = v;
  }
  return out.filter(Boolean);
}

/** Plain content, or the text parts of multimodal "message.contents". */
function messageText(m: Attrs): string {
  if (m[SC.MESSAGE_CONTENT] !== undefined) return String(m[SC.MESSAGE_CONTENT]);
  return list(m, SC.MESSAGE_CONTENTS).map((c) => c[SC.MESSAGE_CONTENT_TEXT]).filter((t) => t !== undefined).join("\n");
}

function errorText(s: RawSpan): string {
  const ex = s.events.find((e) => e.name === "exception");
  return String(s.statusMessage ?? ex?.attributes["exception.message"] ?? "error");
}

function maybeJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return v; }
}
