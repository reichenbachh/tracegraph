---
id: TG-6.2
title: Normalise values for matching
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T12:58:00Z'
labels:
  - unit
milestone: m-0
dependencies: []
parent_task_id: TG-6
priority: high
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
One function that turns a value into its matching key, so equal things match: case for IDs, trailing slash / fragment / http vs https for URLs, surrounding quotes and whitespace.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ORD-123 and ord-123 match
- [x] #2 https://a.com/x/ and http://a.com/x match
- [x] #3 Different values never collapse to the same key in the tests
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
matchKey(value, type) in src/entities.ts. id: trim/quotes/lowercase. url: lowercase host, drop scheme, www., port, #fragment, trailing slash; keep path case + query. path: trim/quotes, drop ./, forward slashes; keep case.
TRAIL: 107 distinct reference values -> 106 keys; only merge is Mercedes_Sosa with/without #Studio_albums (correct).
Known limit: %20 vs literal space in URLs not equated.
See it: npm run show (stage 3, matchKey field) or npm run show -- --args '<json>'.
<!-- SECTION:NOTES:END -->
