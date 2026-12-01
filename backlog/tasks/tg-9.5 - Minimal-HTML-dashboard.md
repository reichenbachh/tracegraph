---
id: TG-9.5
title: Minimal HTML dashboard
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
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
tracegraph dashboard: writes dashboard.html + dashboard.css into .tracegraph/. Everything in one page: run summary, issues ranked, each issue expandable (native <details>, no JavaScript) to show its sample timelines with the flagged step highlighted. No server, no CDN, no framework; opens offline in any browser.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Opens offline in a browser; no network requests
- [x] #2 No JavaScript needed to expand issues
- [x] #3 All text HTML-escaped
- [x] #4 Small: TRAIL dashboard under 200 KB
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
tracegraph dashboard (src/dashboard.ts) -> .tracegraph/dashboard.html + dashboard.css. <details>, no JS, no external URLs, prefers-color-scheme. TRAIL: 54 KB + 2.3 KB. Checked visually with headless Chrome.
<!-- SECTION:NOTES:END -->
