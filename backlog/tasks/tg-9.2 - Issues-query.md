---
id: TG-9.2
title: Issues and samples query
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T15:06:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-8.3
parent_task_id: TG-9
priority: high
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Read issues from SQLite ranked by count or recency, each with its sample traces. One data source for the issues command, the terminal browser and the dashboard.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Both orderings tested
- [x] #2 Each issue comes with its samples
- [x] #3 Empty database returns an empty list
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
readIssues(db, sort) + latestRun(db) in src/db.ts. Issues with example message and parsed samples.
<!-- SECTION:NOTES:END -->
