---
id: TG-8.4
title: Save sample traces for issues
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:42:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-8.3
parent_task_id: TG-8
priority: medium
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Keep up to 3 sample traces per issue with only the step data the report needs (kind, tool, short text, error, step IDs). Never full raw traces.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 At most 3 samples per issue
- [x] #2 Sample size is bounded (long text cut)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
sampleOf(trace, findingsOfOneIssue) in src/group.ts: first step + 3 steps either side of flagged/evidence steps, fields cut to 200 chars, gaps as {skipped:n}, plus highlight/evidence step IDs. saveRun(db, run, findings, traces) stores samples in the same transaction, max 3 per issue, first 3 kept (INSERT OR IGNORE).
TRAIL: 11 samples for 6 issues, 2-8 KB each.
See it: npm run show (stage 6 samples table).
<!-- SECTION:NOTES:END -->
