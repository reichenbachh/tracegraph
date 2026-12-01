---
id: TG-3
title: Read OpenInference traces into clean, linked steps
status: Done
assignee: []
created_date: '2026-12-01T00:06:00Z'
updated_date: '2026-12-01T12:21:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-1
priority: high
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Load OTLP JSON trace files (a file or a folder) that use OpenInference attributes. Turn each trace into ordered steps (user message, AI reply, tool call with args and result, errors) linked by order and parent, with repeated conversation history removed. Use the published constants from @arizeai/openinference-semantic-conventions, not hand-typed attribute names. Official OTel GenAI (gen_ai.*) is out of scope; add later via @arizeai/openinference-genai when someone needs it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Loads all TRAIL traces without crashing
- [x] #2 Each message appears once, in conversation order
- [x] #3 Tool steps carry tool name, parsed args, result and error
- [x] #4 The same trace loaded twice counts once
- [x] #5 Unit tests use small inline traces
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
- Data: scripts/download-trail.sh pulls TRAIL from github.com/patronus-ai/trail-benchmark (MIT; HF copy is gated) into data/trail (gitignored, never commit).
- TRAIL is NOT raw OTLP: it is a Patronus export (nested child_spans, flat attribute objects). src/read.ts reads both OTLP JSON (single doc or JSON lines) and this format; unrecognised JSON files are skipped and reported.
- src/trace.ts normalises OpenInference spans into steps: message, llm, tool, span (failed wrapper). Uses @arizeai/openinference-semantic-conventions constants (zero transitive deps).
- Decisions from real TRAIL data: de-dupe input messages on text only (smolagents relabels roles); skip assistant-role inputs (rewritten copies of earlier replies); report errors at the deepest failing span (437 failing spans -> 247 error steps).
- All 148 TRAIL traces load in ~0.4s with 0 repeated messages.
<!-- SECTION:NOTES:END -->
