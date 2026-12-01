---
id: TG-6.1
title: Extract reference values from tool arguments
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T12:52:00Z'
labels:
  - unit
milestone: m-0
dependencies:
  - TG-3
parent_task_id: TG-6
priority: high
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Walk a tool step's parsed args and return the values that refer to something: URLs, file paths, IDs (e.g. ORD-123, UUIDs, long numbers). Skip free text (search queries, answers, prose) and noise (true, 1, short common words). Returns value + JSON path.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 URL, path and ID values found at any nesting depth
- [x] #2 Search queries and sentences are not returned
- [x] #3 Tested on args from real TRAIL tool calls
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
src/entities.ts: extractReferences(args) -> [{value, path, type: url|path|id}]. Strict rules (documented in docs/index.md): no spaces, length >= 3; URL by shape or key name; path by folder+extension or key name; ID by code shape, UUID or key name (integers only under ID keys). URL key hints beat path shape.

TRAIL: 131 references in 648 tool calls (103 url, 28 path), all from visit_page / inspect_file_as_text / find_archived_url / visualizer. Zero from web_search queries, find_on_page search strings or final answers.

See it: npm run show (stage 3) or npm run show -- --args '<json>'.
<!-- SECTION:NOTES:END -->
