---
id: TG-9.4
title: Browse findings in the terminal
status: Done
assignee: []
created_date: '2026-12-01T14:57:00Z'
updated_date: '2026-12-01T15:06:00Z'
labels:
  - compose
milestone: m-0
dependencies:
  - TG-9.2
parent_task_id: TG-9
priority: high
ordinal: 84000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
tracegraph browse: numbered list of issues (count, checker, template). Type a number to open one: its sample traces drawn as a step-by-step timeline, flagged step highlighted in colour, evidence marked, skipped stretches shown. Enter goes back, q quits. Node readline only, no dependencies; plain output when not a terminal.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Can open any issue and see its timeline with the flagged step highlighted
- [x] #2 Works without colour when piped (no escape codes)
- [x] #3 Runs on the real TRAIL database
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
tracegraph browse (src/browse.ts). readline, no deps. ▶ flagged, • evidence, red errors, skipped gaps. No ANSI when not a TTY or NO_COLOR set.
<!-- SECTION:NOTES:END -->
