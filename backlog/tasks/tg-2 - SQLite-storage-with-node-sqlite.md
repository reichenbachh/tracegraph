---
id: TG-2
title: SQLite storage with node:sqlite
status: Done
assignee: []
created_date: '2026-11-25T14:25:00Z'
updated_date: '2026-12-01T12:21:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-1
priority: high
type: feature
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
One file at .tracegraph/db.sqlite with tables runs, findings, issues, samples (SPEC 6.3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 DB file created on first run
- [x] #2 Confirm node:sqlite works without flags on the minimum Node version; document it
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
- `src/db.ts` exports `openDb(cwd)`: creates `.tracegraph/db.sqlite` and applies the schema (idempotent). Callers (analyze, TG-9) open it; `--help` does not create a DB.
- `node:sqlite` is unflagged from Node 22.13.0; earlier 22.x needs `--experimental-sqlite`. `engines` bumped to `>=22.13`, SPEC 7.2 updated. Verified tests pass with no flags on Node 22.14 and 24.4.
- Node still emits an ExperimentalWarning on load; db.ts filters only that warning.
<!-- SECTION:NOTES:END -->
