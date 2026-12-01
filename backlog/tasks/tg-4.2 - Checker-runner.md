---
id: TG-4.2
title: Checker runner
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T12:25:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-4.1
parent_task_id: TG-4
priority: high
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
runCheckers(traces, checkers, config) returns all findings in a stable order (trace ID, step order, checker ID). A checker that throws on one trace is reported and skipped; the rest still run.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Findings come out in the same order every time
- [x] #2 One crashing checker does not stop the others
- [x] #3 Disabled checkers are not run
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
runCheckers(traces, checkers, config) -> {findings, errors}. Sorted by trace ID, step position, checker ID. Thrown errors recorded per checker+trace. Proven on TRAIL with an example failed-tool checker: 174 findings, identical across two runs, 0 errors.
<!-- SECTION:NOTES:END -->
