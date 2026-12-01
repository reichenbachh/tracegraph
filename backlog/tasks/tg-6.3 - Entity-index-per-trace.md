---
id: TG-6.3
title: Entity index per trace
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:06:00Z'
labels:
  - compose
milestone: m-0
dependencies:
  - TG-6.1
  - TG-6.2
parent_task_id: TG-6
priority: high
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Compose extraction + normalisation: for each reference value the agent used, record every sighting in step order with role given (in a message or tool result) or used (in tool args). Map<key, sightings[]>.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Can answer: where did value X first appear, and was it given or used
- [x] #2 Value given in a tool result and used later counts as given first
- [x] #3 Builds for all TRAIL traces in under 1s total
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
buildEntityIndex(trace) in src/entities.ts -> Map<matchKey, {key, type, value, sightings[{stepId, position, role: given|used, where}]}>. Only used values indexed. Given = message steps + tool results (after the call). AI text never given.
Found in text by: whole-word key match; URL extraction + matchKey; standalone site-relative links (href="/x", ](/x)), not tails of other URLs.
TRAIL: 109 used values, 89 given first, 20 used first, ~25 ms total. Bugs caught on real data: relative links (openreview false alarm), then relative-path-inside-other-URL (benjerry invention missed).
Borderline: Wikipedia URLs built from titles; PMC article at an older address.
See it: npm run show (stage 4), npm run show -- --demo-index.
<!-- SECTION:NOTES:END -->
