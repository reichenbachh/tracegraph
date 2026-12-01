---
id: TG-8.5
title: Analyse pipeline
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:45:00Z'
labels:
  - compose
milestone: m-0
dependencies:
  - TG-5.1
  - TG-7.1
  - TG-8.3
  - TG-8.4
parent_task_id: TG-8
priority: high
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Compose: load traces -> run checkers -> fingerprint -> save run and samples. A plain function, no CLI.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Running it on a folder produces a run, findings and issues in the database
- [x] #2 Same input twice gives identical findings
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
analyse(paths, db, {now?, config?}) in src/analyse.ts: loadTraces -> runCheckers(all checkers) -> saveRun(with traces for samples). Returns {runId, traces, skipped, findings, issues, newIssues, checkerErrors}.
TRAIL twice: ~350 ms/run, 31 findings both times, identical rows, 2nd run newIssues 0, samples stay at 11.
Open question for later (parked, not core): issues.count is a running total, so re-analysing the same traces doubles it (14 -> 28). Per-run counts come from the findings table.
See it: npm run show -- --analyse
<!-- SECTION:NOTES:END -->
