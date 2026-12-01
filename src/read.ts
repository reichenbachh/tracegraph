import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type Attrs = Record<string, unknown>;

/** One span, independent of the file format it came from. */
export interface RawSpan {
  traceId: string;
  spanId: string;
  parentId?: string;
  name: string;
  start: number; // ms since epoch, fractional (keeps µs for ordering)
  status: "ok" | "error" | "unset";
  statusMessage?: string;
  attributes: Attrs;
  events: { name: string; attributes: Attrs }[];
}

/**
 * Reads trace files (or folders of them, recursively) and returns spans grouped by trace ID.
 * Spans with the same trace + span ID are kept once, so loading a file twice changes nothing.
 * Formats: OTLP JSON (one document or JSON lines) and the Patronus export used by TRAIL.
 */
export function readSpans(paths: string[]) {
  const traces = new Map<string, Map<string, RawSpan>>();
  const skipped: string[] = [];
  for (const file of paths.flatMap(expand)) {
    const parsed = parseDocs(readFileSync(file, "utf8"))?.map(fromDoc);
    if (!parsed?.length || parsed.some((p) => !p)) { skipped.push(file); continue; }
    for (const s of parsed.flat() as RawSpan[]) {
      if (!traces.has(s.traceId)) traces.set(s.traceId, new Map());
      traces.get(s.traceId)!.set(s.spanId, s);
    }
  }
  return { traces: new Map([...traces].map(([id, m]) => [id, [...m.values()]])), skipped };
}

function expand(p: string): string[] {
  if (!statSync(p).isDirectory()) return [p];
  return readdirSync(p).sort().flatMap((f) => {
    const full = join(p, f);
    return statSync(full).isDirectory() ? expand(full) : /\.jsonl?$/.test(f) ? [full] : [];
  });
}

function parseDocs(text: string): unknown[] | undefined {
  try { return [JSON.parse(text)]; } catch {}
  try { return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)); } catch { return undefined; }
}

/** Spans from one parsed document, or undefined if it isn't a trace format we know. */
function fromDoc(doc: any): RawSpan[] | undefined {
  if (Array.isArray(doc?.resourceSpans)) return fromOtlp(doc);
  if (typeof doc?.trace_id === "string" && Array.isArray(doc.spans)) return doc.spans.flatMap(fromPatronus);
}

// --- OTLP JSON (https://opentelemetry.io/docs/specs/otlp/#json-protobuf-encoding)

function fromOtlp(doc: any): RawSpan[] {
  return doc.resourceSpans.flatMap((rs: any) =>
    (rs.scopeSpans ?? []).flatMap((ss: any) =>
      (ss.spans ?? []).map((s: any): RawSpan => ({
        traceId: s.traceId,
        spanId: s.spanId,
        parentId: s.parentSpanId || undefined,
        name: s.name ?? "",
        start: Number(BigInt(s.startTimeUnixNano ?? 0) / 1000n) / 1000,
        status: otlpStatus(s.status?.code),
        statusMessage: s.status?.message || undefined,
        attributes: kvList(s.attributes),
        events: (s.events ?? []).map((e: any) => ({ name: e.name ?? "", attributes: kvList(e.attributes) })),
      })),
    ),
  );
}

function otlpStatus(code: unknown): RawSpan["status"] {
  if (code === 2 || code === "STATUS_CODE_ERROR") return "error";
  if (code === 1 || code === "STATUS_CODE_OK") return "ok";
  return "unset";
}

const kvList = (kvs: any[] = []): Attrs => Object.fromEntries(kvs.map((kv) => [kv.key, anyValue(kv.value)]));

function anyValue(v: any): unknown {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("boolValue" in v) return v.boolValue;
  if ("intValue" in v) return Number(v.intValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(anyValue);
  if ("kvlistValue" in v) return kvList(v.kvlistValue.values);
  return undefined;
}

// --- Patronus export (TRAIL): spans nested via child_spans, flat attribute objects

function fromPatronus(s: any): RawSpan[] {
  const span: RawSpan = {
    traceId: s.trace_id,
    spanId: s.span_id,
    parentId: s.parent_span_id || undefined,
    name: s.span_name ?? "",
    start: isoMs(s.timestamp),
    status: s.status_code === "Error" ? "error" : s.status_code === "Ok" ? "ok" : "unset",
    statusMessage: s.status_message || undefined,
    attributes: s.span_attributes ?? {},
    events: (s.events ?? []).map((e: any) => ({ name: e.Name ?? "", attributes: e.Attributes ?? {} })),
  };
  return [span, ...(s.child_spans ?? []).flatMap(fromPatronus)];
}

/** ISO timestamp to ms, keeping sub-millisecond digits (Date.parse drops them). */
function isoMs(ts: string): number {
  const frac = /\.(\d+)/.exec(ts)?.[1] ?? "0";
  return Date.parse(ts.replace(/\.\d+/, "")) + Number(`0.${frac}`) * 1000;
}
