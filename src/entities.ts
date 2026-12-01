import type { Trace } from "./trace.js";

/** A value in a tool call's arguments that points at something (a URL, file, or ID). */
export interface Reference {
  value: string;
  path: string; // where in the args, e.g. "kwargs.url" or "args.0"
  type: "url" | "path" | "id";
}

// Strict on purpose: better to miss a reference than to flag free text. See docs/index.md.
const URL = /^(https?|ftp):\/\/[^\s]+$/i;
const FILE = /^[^\s]*[\/\\][^\s]*\.[a-z0-9]{1,5}$/i;                // has a folder separator and an extension
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z]{2,}[-_]?\d{2,}$/i;                              // ORD-123, INV_0042, item001
const ID_KEY = /(^|_)ids?$|[a-z]Ids?$|ID$|uuid/;                     // id, order_id, orderId, userID, uuid
const URL_KEY = /^(url|uri|link|href)$|_(url|uri)$|[a-z]Url$/i;
const PATH_KEY = /(^|_)(path|file|filename)$|[a-z](Path|File)$/;

/** Finds the reference values in a tool step's parsed arguments, at any nesting depth. */
export function extractReferences(args: unknown): Reference[] {
  const out: Reference[] = [];
  const walk = (v: unknown, path: string, key: string) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, join(path, String(i)), key)); // array items inherit the key
    if (v && typeof v === "object") return Object.entries(v).forEach(([k, x]) => walk(x, join(path, k), k));
    const type = classify(v, key);
    if (type) out.push({ value: String(v).trim(), path, type });
  };
  walk(args, "", "");
  return out;
}

function classify(v: unknown, key: string): Reference["type"] | undefined {
  if (typeof v === "number" && Number.isInteger(v)) return ID_KEY.test(key) ? "id" : undefined; // orderId: 12345
  if (typeof v !== "string") return;
  const s = v.trim();
  if (s.length < 3 || /\s/.test(s)) return; // too short to mean anything, or free text
  if (URL.test(s) || URL_KEY.test(key)) return "url";
  if (FILE.test(s) || PATH_KEY.test(key)) return "path";
  if (UUID.test(s) || CODE.test(s) || ID_KEY.test(key)) return "id";
}

const join = (a: string, b: string) => (a ? `${a}.${b}` : b);

/**
 * Turns a reference into the key used to match it, so different spellings of the same thing are equal.
 *   id:   trim, strip quotes, lowercase                       ORD-123 -> ord-123
 *   url:  lowercase host; drop scheme, www., port, #fragment, trailing slash; keep path case and query
 *                                                             https://www.A.com/x/#top -> a.com/x
 *   path: trim, strip quotes and leading ./, use forward slashes; keep case (file systems can be case-sensitive)
 */
export function matchKey(value: string, type: Reference["type"]): string {
  const v = value.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
  if (type === "id") return v.toLowerCase();
  if (type === "path") return v.replace(/\\/g, "/").replace(/^\.\//, "");
  let u: globalThis.URL;
  try { u = new globalThis.URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `http://${v}`); } catch { return v.toLowerCase(); }
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname.replace(/\/+$/, "");
  return host + path + u.search;
}

/** One place a value appeared: given to the agent (message, tool result) or used by it (tool argument). */
export interface Sighting {
  stepId: string;
  position: number; // 1-based step number in the trace
  role: "given" | "used";
  where: string;    // "message (user)", "tool result of web_search", "visit_page kwargs.url"
}
export interface Entity { key: string; type: Reference["type"]; value: string; sightings: Sighting[] }

/**
 * For every reference the agent used in a tool call: where it first appeared, and whether it was
 * given (in a message or an earlier tool result) before it was used.
 * Given = any message step or tool result. The AI's own replies don't count: writing a URL doesn't make it real.
 * Only used references are indexed; values that were given but never used don't matter here.
 */
export function buildEntityIndex(trace: Trace): Map<string, Entity> {
  const index = new Map<string, Entity>();
  const sources: { stepId: string; position: number; where: string; lower: string; urls: Set<string> }[] = [];
  const addSource = (stepId: string, position: number, where: string, content: unknown) => {
    const text = typeof content === "string" ? content : JSON.stringify(content) ?? "";
    sources.push({ stepId, position, where, lower: text.toLowerCase(), urls: new Set(urlsIn(text).map((u) => matchKey(u, "url"))) });
  };

  trace.steps.forEach((step, i) => {
    const position = i + 1;
    if (step.kind === "message") addSource(step.id, position, `message (${step.role})`, step.text);
    if (step.kind !== "tool") return;

    for (const ref of extractReferences(step.args)) {
      const key = matchKey(ref.value, ref.type);
      let entity = index.get(key);
      if (!entity) index.set(key, (entity = { key, type: ref.type, value: ref.value, sightings: [] }));
      if (!entity.sightings.some((s) => s.role === "given")) {
        const relative = ref.type === "url" ? relativePart(key) : undefined;
        const src = sources.find((s) =>
          (ref.type === "url" && s.urls.has(key)) ||
          containsWord(s.lower, key.toLowerCase()) ||
          (relative !== undefined && containsRelativeLink(s.lower, relative)));
        if (src) entity.sightings.push({ stepId: src.stepId, position: src.position, role: "given", where: src.where });
      }
      entity.sightings.push({ stepId: step.id, position, role: "used", where: `${step.tool} ${ref.path}` });
      entity.sightings.sort((a, b) => a.position - b.position);
    }
    // a tool's result is given to the agent after the call, so it can't explain the call's own arguments
    if (step.result !== undefined) addSource(step.id, position, `tool result of ${step.tool}`, step.result);
  });
  return index;
}

/**
 * The site-relative part of a URL key ("openreview.net/forum?id=x" -> "/forum?id=x"), lowercased, so a page
 * linking with href="/forum?id=x" counts as giving it. Short paths ("/", "/wiki") would match by accident, so skipped.
 */
function relativePart(key: string): string | undefined {
  const i = key.indexOf("/");
  const rel = i === -1 ? "" : key.slice(i).toLowerCase();
  return rel.length >= 10 ? rel : undefined;
}

/**
 * `rel` appears as a standalone relative link: href="/x", ](/x), ='/x'. Not as the tail of another
 * URL: "/flavor-graveyard" must not match inside "benjerry.com/flavors/flavor-graveyard".
 */
function containsRelativeLink(hay: string, rel: string): boolean {
  for (let i = hay.indexOf(rel); i !== -1; i = hay.indexOf(rel, i + 1)) {
    const before = hay[i - 1], after = hay[i + rel.length];
    if (before !== undefined && /["'(=]/.test(before) && (after === undefined || /["')\s<>#]/.test(after))) return true;
  }
  return false;
}

/** URLs written anywhere in free text, trailing punctuation removed. */
function urlsIn(text: string): string[] {
  return (text.match(/(https?|ftp):\/\/[^\s"'<>()[\]{}\\|^`]+/gi) ?? []).map((u) => u.replace(/[.,;:!?]+$/, ""));
}

/** `needle` appears in `hay` without a letter or digit directly before or after (item-001 is not in item-0012). */
function containsWord(hay: string, needle: string): boolean {
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    const before = hay[i - 1], after = hay[i + needle.length];
    if (!(before && /[a-z0-9]/.test(before)) && !(after && /[a-z0-9]/.test(after))) return true;
  }
  return false;
}
