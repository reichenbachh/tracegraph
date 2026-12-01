---
id: TG-8.2
title: Fingerprints
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:30:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-8.1
parent_task_id: TG-8
priority: high
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
fingerprint = stable hash of checker ID + tool name + template (node:crypto).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Same inputs always give the same fingerprint, across processes
- [x] #2 Changing any of the three parts changes it
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
fingerprint(detectorId, tool, template) in src/group.ts: first 12 hex of SHA-256 over the three parts joined by NUL. fingerprintOf(finding) builds the template from the message.
Tested stable across processes; any part change gives a new fingerprint; ("a","bc") != ("ab","c").
TRAIL: 31 findings -> 6 fingerprints (7b116cf148aa invented visit_page URL x14, f41c13a9aa96 page_down loop x11, ...).
See it: npm run show -- data/trail/benchmarking/data (summary at the end), fingerprint field in stage 5.
<!-- SECTION:NOTES:END -->
