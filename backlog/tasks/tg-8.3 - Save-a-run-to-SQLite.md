---
id: TG-8.3
title: Save a run to SQLite
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:39:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-2
  - TG-8.2
parent_task_id: TG-8
priority: high
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
One function: given run info and fingerprinted findings, in one transaction insert the run, upsert issues (count, first/last seen; label untouched), insert findings.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 All-or-nothing: a failure leaves the database unchanged
- [x] #2 Second run adds to counts and moves last seen; labels kept
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
saveRun(db, {startedAt, source, traceCount}, findings) in src/db.ts. One transaction: insert run; upsert issues per fingerprint (new: count=n, first=last=startedAt; existing: count+=n, last_seen=startedAt; label and first_seen untouched); insert findings with run_id, fingerprint, evidence JSON. ROLLBACK on any error.
Tests: grouping, second run (count 1->3, last seen moves, label real kept), failure mid-run leaves runs/issues/findings unchanged.
See it: npm run show -- data/trail/benchmarking/data 915d2c66 (stage 6), or the folder list (issues table at the end). Uses a throwaway DB.
<!-- SECTION:NOTES:END -->
