---
id: TG-7.1
title: Invented-value checker
status: Done
assignee: []
created_date: '2026-12-01T12:21:00Z'
updated_date: '2026-12-01T13:10:00Z'
labels:
  - compose
milestone: m-0
dependencies:
  - TG-6.3
  - TG-4.2
parent_task_id: TG-7
priority: high
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Using the entity index, flag a tool call whose reference value is first seen as used, not given. Built-in allowlist for obvious constants. Finding points at the tool step; evidence is empty or earlier near-misses.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Made-up ID flagged; ID from user message or earlier tool result not flagged
- [x] #2 Allowlisted constants not flagged
- [x] #3 Run on all TRAIL traces: count and 5 examples (true or false alarm) written in task notes
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
src/checkers/invented-value.ts, registered in src/checkers/index.ts. Flags first use of any entity whose first sighting is "used". Built-in allowlist (localhost, 127.0.0.1, 0.0.0.0, example.com, example.org). Evidence for URLs: closest given URL on the same host.

TRAIL: 20 findings in 9 traces.
9 broke something (true problems): Greetham_Uncoupled_2008.pdf and 2023_IPCC_report_85.pdf (AI assumed the files; tool crashed); github numpy issues/9533/timeline, 26843/timeline, 5354/events, 9533/events (404; TRAIL: Resource Not Found); benjerry.com/flavor-graveyard (given was /flavors/flavor-graveyard; not archived); tri-rail 05MAY2019.pdf + 05MAY27_2019.pdf (404).
11 worked (borderline): Wikipedia/Commons history+oldid URLs built from titles, PMC article at the older ncbi address, a Wikimedia image URL.
Tuning idea for later: separate "invented and failed" from "invented and worked" so users can mute the second group.
See it: npm run show -- data/trail/benchmarking/data b1f9b9ba
<!-- SECTION:NOTES:END -->
