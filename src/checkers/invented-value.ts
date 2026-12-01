import type { Checker, Finding } from "../check.js";
import { buildEntityIndex, type Entity } from "../entities.js";

/** Values agents legitimately use without being told. Matched against the matching key (or a URL's host). */
const ALLOW = new Set(["localhost", "127.0.0.1", "0.0.0.0", "example.com", "example.org"]);
// ponytail: built-in list only; tracegraph.yaml (cycle 2) adds the user's own constants

/**
 * Flags a tool call that uses a URL, file or ID nobody gave the agent: its first sighting in the
 * entity index is "used", not "given" (SPEC: grounding). Points at that first use.
 * Evidence: for URLs, the closest URL on the same site that *was* given, if any (what it probably meant).
 */
export const inventedValue: Checker = {
  id: "invented-value",
  kind: "exact",
  run(trace) {
    const entities = [...buildEntityIndex(trace).values()];
    const tools = new Map(trace.steps.flatMap((s) => (s.kind === "tool" ? [[s.id, s.tool] as const] : [])));
    const findings: Finding[] = [];
    for (const e of entities) {
      const first = e.sightings[0];
      if (first.role !== "used" || allowed(e)) continue;
      const tool = tools.get(first.stepId) ?? "";
      const near = e.type === "url" ? closestGivenOnSameSite(e, entities) : undefined;
      findings.push({
        detectorId: "invented-value",
        traceId: trace.id,
        stepId: first.stepId,
        message: `${tool} used ${e.value}, never seen earlier`,
        evidence: near ? [near.sightings.find((s) => s.role === "given")!.stepId] : [],
        tool,
      });
    }
    return findings;
  },
};

const host = (key: string) => key.split(/[/?]/)[0];
const allowed = (e: Entity) => ALLOW.has(e.key) || (e.type === "url" && ALLOW.has(host(e.key)));

/** Given-first URL on the same host sharing the longest start with this one. */
function closestGivenOnSameSite(e: Entity, all: Entity[]): Entity | undefined {
  let best: Entity | undefined, bestLen = 0;
  for (const o of all) {
    if (o === e || o.type !== "url" || o.sightings[0].role !== "given" || host(o.key) !== host(e.key)) continue;
    let n = 0;
    while (n < o.key.length && o.key[n] === e.key[n]) n++;
    if (n > bestLen) [best, bestLen] = [o, n];
  }
  return best;
}
