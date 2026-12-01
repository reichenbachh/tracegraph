# TraceGraph: spec v0.2

## 1. Problem

Teams running AI agents collect traces, but traces don't give answers. To learn why an agent failed, someone reads logs one trace at a time. Nobody can say which failures repeat, how often, or whether last week's fix worked.

## 2. The five questions

TraceGraph exists to answer five questions a team can't answer today. Every feature must answer at least one. If it doesn't, it's out.

| # | Question | Answered by |
|---|---|---|
| Q1 | What is breaking most right now? | Detectors + grouping into issues |
| Q2 | How often, and is it getting worse? | Counts and trends across runs |
| Q3 | Why? Show me the exact step. | HTML report with the failing step highlighted |
| Q4 | Did my change fix it or break something new? | `tracegraph check` in CI |
| Q5 | What's going wrong that I didn't think to look for? | Clustering (v2) + LLM-named groups (v2) |

## 3. Product

A CLI you run on traces you already have. It finds failures, groups repeats into issues, tracks them over time, and blocks a release when things get worse.

```
npx tracegraph analyze ./traces          # find failures, group into issues
npx tracegraph issues                    # ranked list in the terminal
npx tracegraph report                    # single HTML file with evidence
npx tracegraph check --baseline main.json  # CI gate
```

**Principles**

- **Zero setup.** One package, no Docker, no servers, no accounts. State lives in one SQLite file: `.tracegraph/db.sqlite`.
- **Code for exact checks, small models for meaning, LLMs only where judgement is needed.** Core results are the same every run.
- **Bring your own traces.** Reads industry-standard formats. Does not capture or store raw traces.
- **Local by default.** Nothing leaves the machine unless the user turns on an LLM feature.

**Non-goals:** capturing traces, storing raw traces, live dashboards, replacing Langfuse or any trace store, multi-user hosting.

## 4. Users

A developer who ships an LLM agent that calls tools, already records traces (OpenTelemetry, OpenInference, or Langfuse), and wants to know where it breaks without reading logs.

## 5. Why this works

Research on agent failures (the TRAIL benchmark, the MAST study) shows most failures fall into a small set of families. The most costly ones are about **actions**: wrong tool, missing step, invented data, ignored error. Actions are recorded exactly in the trace, so code can check them exactly. Fuzzier problems (unhappy users, refusals, new failure types) are handled by text patterns and small local models. LLMs are used sparingly, on samples, not on every trace.

| Failure | Evidence in the trace | Caught by | Reliability | Version |
|---|---|---|---|---|
| Invented IDs or data | Tool arg value never appeared earlier | `grounding` | High | v1 |
| Claims success, did nothing | Reply says "refunded" but no matching tool call | `claim-without-action` | High | v1 |
| Ignores errors | Tool errored, agent continued as if it worked | `ignored-error` | High | v1 |
| Stuck in a loop | Same tool + same args N times in a row | `loop` | High | v1 |
| Steps in wrong order | e.g. `issueRefund` before `lookupOrder` | `policy-order` | High | v1 |
| Gives up or refuses | "I can't help with that" | `refusal` (phrase list) | Medium-high | v1 |
| User is unhappy | "that's wrong", user repeats the question | `frustration` (phrases + text similarity) | Medium | v1 |
| Answer contradicts tool data | Reply says X, tool returned Y | `contradiction` (local NLI model) | Medium | v2 |
| Unknown failure types | Groups of unusual traces | Embedding clusters | Leads, not verdicts | v2 |
| Subtly bad reasoning | Looks fine on the surface | `--deep` LLM review | Medium, costs money | v2 |

## 6. How it works

```
trace files / Langfuse ─► Adapter ─► Normaliser ─► Trace graph (in memory) ─► Detectors ─► Grouper ─► SQLite
                                                                                                        │
                                                    issues / report / check / label  ◄──────────────────┘
```

| Part | Job |
|---|---|
| Adapter | Reads a source. v1: OTLP JSON files (OpenTelemetry GenAI conventions and OpenInference attributes), Langfuse API. New sources only add an adapter. |
| Normaliser | Maps source data to internal types: `Trace`, `Step` (LLM call, tool call, message), with order and parent links. |
| Trace graph | Built in memory per trace: steps linked by order and parent, plus entities (IDs, emails, URLs, amounts) linked to the steps that produced or used them. This is the "graph" in TraceGraph. No graph database. |
| Detectors | Run against each trace graph and return findings. |
| Grouper | Fingerprints findings and upserts issues in SQLite. |
| Commands | Read SQLite to list, report, compare, and label. |

### 6.1 Detector interface

```ts
interface Detector {
  id: string;                          // "grounding"
  kind: "exact" | "pattern" | "model"; // shown in the report so users know how much to trust it
  run(trace: TraceGraph, config: Config): Finding[];
}

interface Finding {
  detectorId: string;
  traceId: string;
  stepId: string;        // the step to highlight
  message: string;       // "issueRefund used order ORD-991, never seen earlier"
  evidence: string[];    // step IDs that support the finding
  fingerprint: string;   // see 6.2
}
```

Detectors are plain TypeScript. Custom detectors are a file in `.tracegraph/detectors/`.

### 6.2 Fingerprints and issues

`fingerprint = hash(detectorId + tool name + message template)`. The template replaces specific values with placeholders (`issueRefund used order {id}, never seen earlier`), so repeats of the same failure across traces join one issue.

An issue has: count, first seen, last seen, trend vs previous run, sample traces, and a label (`unreviewed`, `real`, `noise`).

### 6.3 Storage (SQLite, one file)

| Table | Holds |
|---|---|
| `runs` | Each `analyze` run: time, source, trace count |
| `findings` | One row per finding, with run ID |
| `issues` | One row per fingerprint, with counts and label |
| `samples` | Minimal step data for a few sample traces per issue, enough to draw the report. Not full raw traces. |

Uses Node's built-in `node:sqlite`, so there's no native module to compile.

## 7. Requirements

### 7.1 Functional, v1

| ID | Requirement | Answers |
|---|---|---|
| F1 | Import OTLP JSON files or a folder (OpenTelemetry GenAI + OpenInference attributes). | — |
| F2 | Import from Langfuse API for a project and time range. Re-imports must not create duplicates. | — |
| F3 | Build the in-memory trace graph: steps, order, parents, entities (regex + JSON paths). | — |
| F4 | Exact detectors: `grounding`, `claim-without-action`, `ignored-error`, `loop`, `policy-order`. | Q1 |
| F5 | Pattern detectors: `refusal`, `frustration`, with default phrase lists the user can extend. | Q1 |
| F6 | Group findings into issues by fingerprint. | Q1 |
| F7 | Store each run, and show per-issue counts and change vs the previous run. | Q2 |
| F8 | `issues`: ranked terminal table (by count, by growth, or by recency), plus `--json`. | Q1, Q2 |
| F9 | `report`: one self-contained HTML file. Each issue shows its explanation, detector kind, trend, and a sample trace as a step-by-step timeline with the failing step highlighted. No server, no CDN. | Q3 |
| F10 | `check`: compare a run to a baseline file. Exit non-zero on new issues or issues that grew past a threshold. Prints a short summary for CI logs. | Q4 |
| F11 | `export`: write the current issues to a baseline JSON file for `check`. | Q4 |
| F12 | `label <issue> real|noise`: noise mutes an issue in reports and `check`. Labels are kept as examples for v2 matching. | Q1, Q5 |
| F13 | One config file `tracegraph.yaml`: policy-order rules, extra phrases, grounding allowlist (known constants), `check` thresholds, detector on/off. | — |

### 7.2 Non-functional, v1

- `npx tracegraph analyze` works on a fresh machine with Node 22.13+ (first version where `node:sqlite` needs no flag; earlier 22.x needs `--experimental-sqlite`). Nothing else to install.
- 10k traces analysed in under 1 minute on a laptop.
- Exact and pattern detectors are deterministic: same traces in, same findings out.
- No network calls except the Langfuse adapter.

### 7.3 Example config

```yaml
policies:
  - before: lookupOrder
    then: issueRefund
grounding:
  allow: ["SUPPORT-DESK", "default"]
phrases:
  frustration: ["that's not what I asked"]
check:
  fail_on_new: true
  fail_on_growth_pct: 25
```

## 8. Version 2: meaning and judgement

Adds Q5 and deeper checks. Everything here is opt-in.

| ID | Feature | How |
|---|---|---|
| S1 | Cluster failures and unusual traces | Small local embedding model (e.g. all-MiniLM-L6-v2, ~25 MB, via transformers.js), downloaded on first `--semantic` use. Pinned model version and fixed seed, so results repeat. |
| S2 | "More like this" | Find traces similar to one the user marks. |
| S3 | Learn from labels | Compare new traces to the user's `real` and `noise` examples. Lowers false alarms and finds repeats over time. |
| S4 | `contradiction` detector | Local NLI model checks if the final reply contradicts tool output. |
| S5 | Name and explain clusters | Send one sample per cluster to an LLM (user's own key). About 20 calls, not 10,000. |
| S6 | Draft rules from plain English | `tracegraph rule "never promise a refund without issuing one"`. An LLM drafts a detector or config entry, the user reviews and commits it, and it runs without the LLM from then on. |
| S7 | `--deep` | LLM review of flagged traces only. |

All LLM output is cached by a hash of its input, so re-runs are free and give the same answer.

## 9. Out of scope

Graph database, web server, accounts and multi-tenancy, live streaming, alerts, hosted service, storing raw traces. Revisit only if users ask and one of the five questions needs it.

## 10. Known limits

- TraceGraph only sees what's in the trace. Poor tracing gives poor results.
- Phrase lists need tuning per product. Defaults must be good out of the box.
- Without `--deep`, subtle reasoning errors that leave no trace evidence are missed.
- Clusters are leads for a human to check, not verdicts.
- Embeddings show what a text is about, not whether it's correct. They group; they don't judge.

## 11. Testing

- Unit tests per detector on small hand-written trace fixtures, including traces that should **not** trigger (false-alarm checks).
- Benchmark on **TRAIL** (148 real traces, 841 labelled errors, MIT licence, OpenInference format). Report precision and recall per detector in the README.
- Determinism test: analyse the same fixtures twice and confirm the findings are identical.

## 12. Build order

Cycles of build, test on real traces, polish. See `ROADMAP.md` and the `backlog/` board.

1. Working core: read traces, loop + grounding, issues, `analyze` + `issues`.
2. All mistake checkers, scored on TRAIL, then tuned.
3. Trends, HTML report, labels.
4. `export` + `check`, Langfuse, npm release.
5. Then v2, starting with S1 clustering.
