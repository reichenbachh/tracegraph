# TraceGraph

Find what's breaking in your AI agent's traces. TraceGraph reads the traces you already record
(OpenTelemetry / OpenInference), finds failures, groups repeats into issues, and shows each one
with the exact step that went wrong. Local, no servers, no accounts.

```
tracegraph analyze ./traces      # find failures, group into issues
tracegraph browse                # explore them in the terminal
tracegraph dashboard             # one-page HTML view
```

How it works, in plain words: [docs/index.md](docs/index.md). Small readable examples: [examples/](examples/README.md).

## Benchmarks

**The test:** [TRAIL](https://github.com/patronus-ai/trail-benchmark) is 148 real agent traces where humans marked every error they found: **841 errors** in total. That's the answer key. We run TraceGraph on the same traces and compare what it flags with what the humans marked.

Reproduce: `./scripts/download-trail.sh && npm run benchmark`. One entry per milestone, newest last.

### Cycle 1: Working core (2026-12-01)

| Question | Result |
|---|---|
| Of the 841 errors humans marked, how many did TraceGraph catch? | **40 (5%)**. Missed 801 (95%). |
| Of the 140 traces that contain errors, how many did it flag? | **17 (12%)** |
| Of the 31 things it flagged, how many did humans also mark as errors? | **15 (48%)**. Humans didn't mark every error, so: |
| Of the 31 things it flagged, how many were real problems? (read one by one) | **20 (65%)**. The other 11 were URLs the agent guessed that happened to work. |
| Speed | 148 traces in 0.5 s |

**Why it misses 95%:** only 2 of the 20 kinds of error TRAIL uses are covered so far (being stuck in a loop, making up URLs/files/IDs). Most of TRAIL's errors are kinds we don't check yet, e.g. bad formatting (197) and not following instructions (156). Each new checker in Cycle 2 should move the first number up.

**By checker:**

| Checker | Flagged | Real (read one by one) | Caught, of the TRAIL errors of its kind |
|---|---|---|---|
| loop | 11 | 11 | 3 of 57 "Resource Abuse" (most of those aren't identical repeated calls) |
| invented-value | 20 | 9 | 4 of 7 "Resource Not Found" |
