---
id: TG-9.1
title: analyze command
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T15:08:00Z'
labels:
  - compose
milestone: m-0
dependencies:
  - TG-8.5
parent_task_id: TG-9
priority: high
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
tracegraph analyze <path...>: runs the pipeline, prints a short summary (traces read, files skipped, findings, issues new/total).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Works on a file, a folder, several paths
- [x] #2 Missing path or no traces gives a clear error and non-zero exit
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
src/cli.ts analyze: checks paths exist, runs analyse() into .tracegraph/db.sqlite in the cwd, prints summary (traces, skipped files up to 5, findings, issues, new, checker crashes, run #). analyse() now throws "No traces found" before saving anything.
TRAIL: 148 traces, 31 findings, 6 issues; second run 0 new.
The project folder now holds a real .tracegraph/db.sqlite with TRAIL as run #1 (gitignored).

Follow-up (user request): analyze now prints a clear state (✔ Analysis complete / ✖ Analysis failed: ...), writes the dashboard every run, and in a terminal shows a menu: 1 view in terminal (browse), 2 open dashboard in default browser (open/xdg-open/start; TRACEGRAPH_OPEN overrides for tests), q quit. No menu when stdin/stdout is not a TTY (CI). --interactive forces it.
<!-- SECTION:NOTES:END -->
