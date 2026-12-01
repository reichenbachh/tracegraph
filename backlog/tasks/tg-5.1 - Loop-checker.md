---
id: TG-5.1
title: Loop checker
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T12:36:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-4.2
parent_task_id: TG-5
priority: high
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Flag N or more consecutive identical tool calls (same tool, deep-equal args; default N=3). Steps between calls that are only messages do not break the run; a different tool call does. One finding per run of repeats, pointing at the first repeat with all repeats as evidence.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Flags 3 identical calls in a row; not 2
- [x] #2 Same tool with different args is not flagged
- [x] #3 Argument key order does not matter (deep-equal)
- [x] #4 Run on all TRAIL traces: no crash; count and 5 examples written in task notes
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
src/checkers/loop.ts. Rule: same tool + same args (key order ignored) + same result + same error, 3+ times in a row. Only another tool call breaks a streak; AI steps in between do not. A changed result counts as progress (scrolling/paging), so it is not a loop. Threshold hard-coded at 3 until the config file.

TRAIL: 11 findings in 10 traces, all page_down called with broken args and failing every time (e.g. 59365b27: 7 in a row; 860f9d45: 3 then 4; dcb89b6b: 4; 0140b3f6: 3; f84e4dfe: 3). All 11 are real per TRAIL's own labels: 10 traces carry a Resource Abuse label about the repeated page_down calls, the 11th (14be0e98) describes the repetition under Formatting / Context Handling.

For the benchmark: TRAIL mostly labels the LLM span that decided to call the tool, not the TOOL span. Only 2/11 findings matched by exact span ID.
<!-- SECTION:NOTES:END -->
