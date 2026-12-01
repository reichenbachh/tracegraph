import type { Checker, Finding } from "../check.js";
import type { Step } from "../trace.js";

type ToolStep = Extract<Step, { kind: "tool" }>;

/** Consecutive identical tool calls before it counts as a loop. */
const MIN_REPEATS = 3; // ponytail: hard-coded until the config file (cycle 2) makes it configurable

/**
 * Flags the agent calling the same tool with the same arguments, and getting the same result,
 * MIN_REPEATS or more times in a row. Only another tool call breaks a streak; AI messages in
 * between don't. A changed result means progress (scrolling, paging), so it breaks the streak.
 */
export const loop: Checker = {
  id: "loop",
  kind: "exact",
  run(trace) {
    const findings: Finding[] = [];
    let streak: ToolStep[] = [];
    const flush = () => {
      if (streak.length < MIN_REPEATS) return;
      const failed = streak.every((s) => s.error);
      findings.push({
        detectorId: "loop",
        traceId: trace.id,
        stepId: streak[1].id, // first repeat
        message: `${streak[0].tool} called ${streak.length} times in a row with the same arguments${failed ? ", failing every time" : ""}`,
        evidence: streak.map((s) => s.id),
        tool: streak[0].tool,
      });
    };
    for (const step of trace.steps) {
      if (step.kind !== "tool") continue;
      const prev = streak.at(-1);
      if (prev && prev.tool === step.tool && same(prev.args, step.args) && same(prev.result, step.result) && prev.error === step.error) {
        streak.push(step);
      } else {
        flush();
        streak = [step];
      }
    }
    flush();
    return findings;
  },
};

/** Deep equality that ignores object key order. */
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x)) ?? "undefined";
