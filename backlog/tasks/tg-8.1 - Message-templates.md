---
id: TG-8.1
title: Message templates
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:19:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-4.1
parent_task_id: TG-8
priority: high
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Turn a finding message into a template by replacing specific values with placeholders: 'visit_page used https://x.com/a, never seen earlier' -> 'visit_page used {url}, never seen earlier'.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Two findings that differ only in values give the same template
- [x] #2 Different mistakes give different templates
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
templateOf(message) in src/group.ts. Word-by-word: {url} (scheme), {id} (code/UUID), {n} (number), {path} (file with extension; needs a folder or a 2+ char extension so "e.g." is left alone). Trailing punctuation kept outside.
TRAIL: 31 findings -> 6 templates (11 loops -> 1; 14 invented visit_page URLs -> 1).
Bug caught by tests: .jsonld (6-letter extension) was not treated as a path; widened to 8.
See it: npm run show -- data/trail/benchmarking/data (summary at the end), template field in stage 5.
<!-- SECTION:NOTES:END -->
