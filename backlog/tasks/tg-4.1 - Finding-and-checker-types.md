---
id: TG-4.1
title: Finding and checker types
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T12:25:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-3
parent_task_id: TG-4
priority: high
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TypeScript types per SPEC 6.1: Detector {id, kind, run(trace, config)} and Finding {detectorId, traceId, stepId, message, evidence[], tool?}. Fingerprint is added later by grouping, not by checkers.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Types compile and are exported from one module
- [x] #2 A trivial example checker in a test returns a typed finding
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
src/check.ts: Finding, Checker, CheckerKind, Config. Fingerprint deliberately left off Finding; grouping (8.2) adds it. Config is only {disabled?: string[]} until the config file (cycle 2).
<!-- SECTION:NOTES:END -->
