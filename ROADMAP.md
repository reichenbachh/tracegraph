# TraceGraph roadmap

See `SPEC.md` for the full design. The task board lives in `backlog/` (run `backlog board` or `backlog browser`).

## v1: built in cycles of build, test, polish

Each cycle builds working features, tests them on real traces (TRAIL), then fixes what testing found.

| Cycle | Goal | You can show |
|---|---|---|
| **1 Working core** | Read real traces, catch loops and invented IDs, group into issues | `tracegraph analyze ./traces && tracegraph issues` on real data |
| **2 All mistake checkers** | Every v1 checker, scored against TRAIL, then tuned | Precision and recall per checker |
| **3 See it and act on it** | Trends, HTML report, real/noise labels | The report with the bad step highlighted |
| **4 CI, Langfuse and release** | `export` + `check`, Langfuse import, npm release | `npx tracegraph` works for anyone |

## v2: meaning and judgement (after v1 ships)

- Cluster failures with a small local embedding model (Q5)
- "More like this" and learning from labels
- `contradiction` detector (local NLI model)
- LLM names clusters and drafts rules from plain English
- `--deep` LLM review of flagged traces

## Done means

v1 is done when a stranger can run `npx tracegraph analyze` on their own trace files, get a ranked issue list and an HTML report, gate CI with `check`, and read honest TRAIL scores in the README.
