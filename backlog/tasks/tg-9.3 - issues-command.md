---
id: TG-9.3
title: issues command
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T15:06:00Z'
labels:
  - compose
milestone: m-0
dependencies:
  - TG-9.2
parent_task_id: TG-9
priority: high
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
tracegraph issues [--sort count|recent] [--json]: readable terminal table, or JSON for scripts.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Table fits an 80-column terminal
- [x] #2 --json output is valid JSON with the same rows
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
tracegraph issues [--sort count|recent] [--json]. Table fits the terminal width (80 default).
<!-- SECTION:NOTES:END -->
