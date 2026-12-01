# TraceGraph docs index

How TraceGraph works, in plain words. One section per part; new checkers are added as they are built.

- [The pipeline](#the-pipeline)
- [Entity tracking](#entity-tracking)
  - [Reference extraction](#reference-extraction): which tool arguments point at something
  - [Matching keys](#matching-keys): different spellings of the same thing become equal
  - [Entity index](#entity-index): where each used value first came from
- [Checkers](#checkers)
  - [loop](#loop): the agent is stuck repeating itself
  - [invented-value](#invented-value): the agent used a URL, file or ID nobody gave it
- [Grouping into issues](#grouping-into-issues)
  - [Message templates](#message-templates): repeats of the same mistake read the same
  - [Fingerprints](#fingerprints): a short, fixed ID for each kind of mistake
  - [Saving a run](#saving-a-run): run, issues and findings stored in SQLite
  - [Samples](#samples): a trimmed copy of a few traces per issue, for the report
- [The analyse pipeline](#the-analyse-pipeline): everything above as one function
- [Commands](#commands)
  - [analyze](#analyze): run the analysis on trace files
  - [issues](#issues): ranked table in the terminal
  - [browse](#browse): open issues in the terminal, see the bad step
  - [dashboard](#dashboard): one-page HTML view of everything

See it on real data: `npm run show` (explained at the bottom). Small readable examples: [`examples/`](../examples/README.md).

---

## The pipeline

```
trace file ──► spans ──► steps ──► checkers ──► findings
```

| Stage | What it is |
|---|---|
| **Trace** | The recording of one agent doing one task, start to finish. |
| **Span** | One thing that happened inside it: an AI call, a tool call, or a wrapper that groups others. |
| **Step** | A cleaned-up span: `message` (input to the AI), `llm` (AI reply), `tool` (tool call with args, result, error), or `span` (something else that failed). |
| **Checker** | A small piece of code that looks at a trace's steps for one kind of mistake. |
| **Finding** | One mistake a checker spotted: which step, a message, and the steps that prove it. |

---

## Entity tracking

Goal: for every value the agent passes to a tool, know where it first came from. Built in three parts: reference extraction, matching keys, and the per-trace index (all done).

### Reference extraction

**The job:** look at a tool call's arguments and pick out the values that **point at something** (a URL, a file, an ID). These are the values that should have come from somewhere. Free text (search queries, answers) is supposed to be new, so it's skipped.

**Example:**
```
placeOrder { itemId: "Item-001", quantity: 1, note: "which is an apple" }
→ [{ value: "Item-001", path: "itemId", type: "id" }]
```
`quantity` is a plain number and `note` is a sentence, so neither is a reference.

**The rules (strict on purpose: better to miss one than to flag free text):**

1. Values with spaces, or shorter than 3 characters, are never references.
2. **URL:** starts with `http://`, `https://` or `ftp://`, or sits under a key like `url`, `link`, `image_url`.
3. **File path:** has a folder separator and an extension (`data/report.pdf`), or sits under a key like `path`, `file_path`.
4. **ID:** looks like a code (`ORD-123`, `INV_0042`), a UUID, or sits under a key like `id`, `order_id`, `userId`. Whole numbers count only under an ID key (`orderId: 98231`).
5. Everything else is skipped, including plain words (`apple`) and plain numbers (`33149`).

**On TRAIL:** 131 references in 648 tool calls (103 URLs, 28 file paths), all from tools that take a URL or file (`visit_page`, `inspect_file_as_text`, `find_archived_url`, `visualizer`). None from search queries, page searches or final answers.

**Limits:** IDs in unusual formats (`A7x9`) under a key without "id" in its name are missed. That's the price of being strict.

Code: `src/entities.ts` · Tests: `test/entities.test.js`

### Matching keys

**The job:** the same thing gets written different ways (`ORD-123` / `ord-123`, `https://www.a.com/x/` / `http://a.com/x`). Each reference gets a **matching key**; two values are "the same" when their keys are equal.

| Type | What changes | Example |
|---|---|---|
| ID | trim spaces and quotes, lowercase | `" ORD-123 "` → `ord-123` |
| URL | lowercase the domain; drop `http(s)://`, `www.`, port, `#section`, trailing `/` | `https://www.A.com/x/#top` → `a.com/x` |
| Path | trim spaces and quotes, drop leading `./`, use `/` | `.\data\report.pdf` → `data/report.pdf` |

**Kept on purpose, so different things stay different:**
- URL path and query keep their case and values (`/Page` ≠ `/page`, `?id=1` ≠ `?id=2`)
- file paths keep their case (`Data/Report.pdf` ≠ `data/report.pdf`)

**On TRAIL:** 107 distinct reference values give 106 keys. The one merge is correct: the same Wikipedia page with and without `#Studio_albums`.

**Limits:** `%20` and a literal space in a URL don't match yet.

Code: `matchKey` in `src/entities.ts` · Tests: `test/entities.test.js`

### Entity index

**The job:** for every value the agent used in a tool call, list every place it appeared, in order, and say whether it was **given** to the agent before it was **used**.

**How it works:** walk the steps in order, keeping a pile of everything the agent has received so far.

1. A **message** (user, system, tool response) goes on the pile.
2. A **tool call**: extract its references; for each one, look through the pile for it. Found = given; not found = used first.
3. Then the tool's **result** goes on the pile (after the call, so a tool's own result can't explain its own arguments).

The AI's own replies never go on the pile: writing a URL in its reasoning doesn't make it real.

**Example** (`npm run show -- --demo-index`):
```
#1 user:            "Place an order for Item-001 which is an apple"
#3 placeOrder       itemId: "Item-001"   → given at #1   ✓
#4 placeOrder       itemId: "Item-007"   → used first    ✗ (never given)
```

**How a value is found in the pile:**
- the matching key appears as a whole word (`item-001` is not inside `item-0012`)
- for URLs, also any URL in the text with the same matching key (`http://www.A.com/x/` gives `https://a.com/x`)
- for URLs, also a **standalone** site-relative link (`href="/forum?id=x"` gives `openreview.net/forum?id=x`), but not the tail of a different URL (`/flavors/flavor-graveyard` does not give `/flavor-graveyard`)

**On TRAIL:** 109 used values; 89 given first, **20 used first**, built in ~25 ms for all 148 traces. The used-first ones are mostly real inventions: a PDF the AI said it was "assuming" existed, GitHub `/timeline` URLs it built (TRAIL labels them Resource Not Found), a Ben & Jerry's URL with `/flavors` dropped, Tri-Rail PDFs that appear nowhere. Borderline: Wikipedia URLs built from a page title, and the same article at an older address (PMC).

**Limits:** values the agent's framework rewrites and resends as a "user" message count as given, so some inventions are missed.

Code: `buildEntityIndex` in `src/entities.ts` · Tests: `test/entity-index.test.js`

---

## Checkers

### loop

**The mistake:** the agent is stuck, doing the exact same thing over and over.

**How it spots it, in simple terms:**

1. Ignore everything except tool calls.
2. Line the tool calls up in order.
3. Compare each one with the one right before it. Same tool, same arguments, same result? Then it's a repeat.
4. Count repeats in a row. Anything different resets the count to 1.
5. Three or more in a row means a loop.

```
page_down  ✖ failed      count 1
page_down  ✖ failed      count 2   same as before
page_down  ✖ failed      count 3   same as before  →  LOOP
search     ✓             count 1   different, reset
```

**What it does not flag:**

| Situation | Why it's fine |
|---|---|
| The same tool used several times with other tools in between | Normal work, not being stuck. |
| The same tool with different arguments (`search "a"`, `search "b"`) | Trying different things. |
| The same call with a different result each time (scrolling down a page) | Progress is being made. |
| Only two repeats | Could be a single retry. |

**The AI thinking between calls doesn't count.** In `page_down, (AI thinks), page_down, (AI thinks), page_down` the thinking is skipped, so it's still three in a row.

**What it produces:**

```json
{
  "detectorId": "loop",
  "message": "page_down called 3 times in a row with the same arguments, failing every time",
  "stepId": "32436d87b20d920f",
  "evidence": ["cbf079fb3ba8eb3e", "32436d87b20d920f", "74ca52bd15dc240f"],
  "tool": "page_down"
}
```

`stepId` is the first repeat (the moment it started looping); `evidence` lists every call in the loop.

**On TRAIL:** 11 loops found in 10 traces, all `page_down` failing with broken arguments. TRAIL's own human labels confirm all 11.

**Limits:**
- Only tool calls are checked. An agent repeating itself in plain text, or re-running the same code, isn't caught yet.
- The threshold (3) is fixed until the config file exists.

Code: `src/checkers/loop.ts` · Tests: `test/loop.test.js`

### invented-value

**The mistake:** the agent acts on a URL, file or ID that nobody gave it, i.e. it made it up.

**How it spots it, in simple terms:**

1. Build the [entity index](#entity-index) for the trace.
2. For every value whose **first** sighting is "used" (nobody gave it before), raise a finding at that first use.
3. Skip known constants (`localhost`, `example.com`, ...).
4. For URLs, add the closest URL on the same site that *was* given as evidence: what the agent probably meant.

```
#37 web_search result:   https://www.benjerry.com/flavors/flavor-graveyard     (given)
#56 find_archived_url:   https://www.benjerry.com/flavor-graveyard             (never given → flagged)
```

**What it produces:**
```json
{
  "detectorId": "invented-value",
  "message": "find_archived_url used https://www.benjerry.com/flavor-graveyard, never seen earlier",
  "stepId": "797e9814dfc62698",
  "evidence": ["8802d64c10cd2f51"],
  "tool": "find_archived_url"
}
```
`evidence` is the search result that contained the real URL.

**On TRAIL:** 20 findings in 9 traces.
- **9 broke something:** two PDFs the AI "assumed" existed (crashed), four GitHub `/timeline` and `/events` URLs it built (404, labelled Resource Not Found by TRAIL), the Ben & Jerry's URL with `/flavors` dropped (not found), two Tri-Rail PDFs (404).
- **11 were guesses that worked:** Wikipedia history/revision pages built from a page title, an article at an older PMC address. Used without being given, but harmless here.

**Limits:**
- It can't tell a lucky guess from a harmful one. For a support bot, an invented order ID that "works" is the worst case, so success isn't treated as fine.
- Built-in allowlist only until the config file exists.

Code: `src/checkers/invented-value.ts` · Tests: `test/invented-value.test.js`

---

## Grouping into issues

Goal: the same mistake across many traces becomes **one issue** with a count. Built in steps: message templates, fingerprints, saving to the database, samples (all done).

### Message templates

**The job:** finding messages contain specific values, so no two look alike. Replace the values with placeholders so repeats of the same mistake read the same.

```
visit_page used https://github.com/numpy/numpy/issues/9533/timeline, never seen earlier
visit_page used https://github.com/numpy/numpy/issues/26843/timeline, never seen earlier
                         ↓
visit_page used {url}, never seen earlier
```

**Placeholders**, checked word by word (values never contain spaces; trailing punctuation stays outside):

| Placeholder | Replaces | Example |
|---|---|---|
| `{url}` | anything starting `http://`, `https://`, `ftp://` | `https://a.com/x` |
| `{id}` | codes and UUIDs | `ORD-123`, `Item-007` |
| `{n}` | numbers | `3`, `7` |
| `{path}` | file names with an extension | `report.pdf`, `data/x.jsonld` |

Everything else (tool names, wording) is kept, so different tools or different mistakes stay apart.

**On TRAIL:** 31 findings share **6 templates**. All 11 loops become one; the 14 invented `visit_page` URLs become one.

Code: `templateOf` in `src/group.ts` · Tests: `test/group.test.js`

### Fingerprints

**The job:** give each kind of mistake a short ID that never changes, so it can be stored, compared between runs, and typed (`tracegraph label 7b116c noise`).

**How:** combine three things and hash them (SHA-256, built into Node), keeping the first 12 characters:

```
checker   invented-value
tool      visit_page
template  visit_page used {url}, never seen earlier
          → 7b116cf148aa
```

- **Same three inputs → same fingerprint**, today, next month, on any machine. That's how this week's issue is matched to last week's.
- **Change any one → different fingerprint.** Same sentence from two checkers stays apart; same mistake on two tools stays apart.

**On TRAIL:** 31 findings → 6 fingerprints, i.e. 6 future issues.

Code: `fingerprint`, `fingerprintOf` in `src/group.ts` · Tests: `test/group.test.js`

### Saving a run

**The job:** store one `analyze` run in `.tracegraph/db.sqlite`, all or nothing.

| Table | What gets written |
|---|---|
| `runs` | one row: when, what was analysed, how many traces |
| `issues` | one row per fingerprint. **New** kind of mistake: added, first seen = last seen = now. **Already known**: count goes up, last seen moves to now. First seen and the label are never touched. |
| `findings` | one row per finding, linked to the run (`run_id`) and its issue (`fingerprint`), with the real message and evidence |

**All or nothing:** everything happens in one transaction. If anything fails halfway, nothing from that run is saved.

**Example**, two runs a week apart:
```
run 1 (Dec 1):  2 invented URLs   → issue 7b116c…  count 2, first seen Dec 1, last seen Dec 1
run 2 (Dec 8):  3 invented URLs   → issue 7b116c…  count 5, first seen Dec 1, last seen Dec 8
```
The findings table keeps 2 rows for run 1 and 3 for run 2, which is how per-run trends are worked out later.

Code: `saveRun` in `src/db.ts` · Tests: `test/db.test.js`

### Samples

**The job:** the HTML report needs to show *where* in a trace each issue happened. Raw traces aren't stored (they can be megabytes each), so each issue keeps a **trimmed copy of up to 3 traces**.

**What's kept from a trace:**
- the first step (so the task is visible)
- 3 steps either side of every flagged step and every evidence step
- each field (text, args, result, error) cut to 200 characters
- skipped stretches marked as `{ "skipped": 36 }`
- which steps to highlight, and which are evidence

**Example** (loop in trace 5f3a0a7f):
```
#1   message (user)   "Below I will present you a task…"
     … 36 steps skipped …
#41  tool page_down   error: unexpected keyword argument ''    ← evidence
#45  tool page_down   error: unexpected keyword argument ''    ← highlighted (first repeat)
#49  tool page_down   error: unexpected keyword argument ''    ← evidence
     … 36 steps skipped …
```

**Rules:** at most 3 samples per issue; the first 3 traces seen are kept, later runs don't replace them. Saved in the same transaction as the run.

**On TRAIL:** 11 samples for 6 issues, 2–8 KB each (traces are up to 4.4 MB).

Code: `sampleOf` in `src/group.ts`, saving in `saveRun` (`src/db.ts`) · Tests: `test/group.test.js`, `test/db.test.js`

---

## The analyse pipeline

**The job:** run everything above in one go. No new logic, just the pieces joined in order:

```
load traces  →  run every checker  →  save run + issues + findings + samples
(files → steps)  (loop, invented-value)   (templates and fingerprints happen here)
```

**What it returns:**
```json
{ "runId": 1, "traces": 148, "skipped": [], "findings": 31, "issues": 6, "newIssues": 6, "checkerErrors": [] }
```
- `skipped`: files that weren't traces (left out, not fatal)
- `newIssues`: kinds of mistake never seen in earlier runs
- `checkerErrors`: any checker that crashed on a trace (the rest still ran)

**On TRAIL, run twice:** ~350 ms per run. Both runs give the same 31 findings; the second has 0 new issues; issue counts add up (14 → 28).

This is a plain function. The `analyze` command (next) wraps it for the terminal.

Code: `analyse` in `src/analyse.ts` · Tests: `test/analyse.test.js`

---

## Commands

Until the package is installed, run commands as `node dist/cli.js <command>` (after `npm run build`). Installed, it's `tracegraph <command>`.

### analyze

```
tracegraph analyze data/trail/benchmarking/data
```
```
✔ Analysis complete
  Analysed 148 traces (0 files skipped)
  31 findings in 6 issues (6 new)
  Saved to .tracegraph/db.sqlite (run #1)
  Dashboard: file:///…/.tracegraph/dashboard.html

What next?
  1  View results in the terminal
  2  Open the dashboard in your browser
  q  Quit
>
```

- Every run ends with **✔ Analysis complete** or **✖ Analysis failed: …** (exit code 1, nothing saved).
- The dashboard is written automatically on every successful run.
- **In a terminal** you get the menu: `1` opens the terminal browser (`q` there brings you back to the menu), `2` opens the dashboard in your default browser, `q` quits.
- **Not in a terminal** (CI, piped, saved to a file): no menu, just the summary and the dashboard link.
- Takes a file, a folder, or several paths. Saves to `.tracegraph/db.sqlite` **in the folder you run it from**.
- Files that aren't traces are skipped and listed (first 5). A checker that crashes on a trace is listed; the run still completes.

**Failures:**

| Situation | Message |
|---|---|
| no path given | `Usage: tracegraph analyze <file-or-folder>...` |
| path doesn't exist | `✖ Analysis failed: No such file or folder: ./tracez` |
| no traces in it | `✖ Analysis failed: No traces found in docs` |

Code: `src/cli.ts` · Tests: `test/cli.test.js`

All three viewing commands below read what `analyze` saved in `.tracegraph/db.sqlite`. Run them in the same folder. Before any analysis they say `Nothing analysed here yet`.

### issues

```
tracegraph issues                 # ranked by count
tracegraph issues --sort recent   # most recently seen first
tracegraph issues --json          # for scripts
```
```
Run #1 · 2026-12-01 15:03 · 148 traces · 31 findings · 6 issues

  #  count  checker          issue
  1     14  invented-value   visit_page used {url}, never seen earlier
  2     11  loop             page_down called {n} times in a row with the sa…
```

### browse

```
tracegraph browse
```
Shows the numbered list. Type a number to open an issue: its sample traces as step-by-step timelines. Enter goes back, `q` quits.

- `▶` (red in colour) = the flagged step
- `•` (yellow) = evidence
- red = a step that errored
- `… 36 steps skipped …` = parts of the trace left out

Colour only in a real terminal; piped or saved to a file it's plain text.

### dashboard

```
tracegraph dashboard
```
```
Dashboard written (54 KB): 6 issues
Open: file:///…/.tracegraph/dashboard.html
```
Writes `.tracegraph/dashboard.html` and `.tracegraph/dashboard.css`. Open the link in any browser, offline.

- One page: run summary, issues ranked; click an issue to expand its sample timelines, flagged step in red, evidence in yellow.
- **No JavaScript** (issues expand with the browser's built-in `<details>`), no server, no CDN, follows light/dark mode.
- All text is HTML-escaped. All of TRAIL is ~55 KB.

Regenerate it after each `analyze`.

Code: `readIssues` in `src/db.ts`, `src/browse.ts`, `src/dashboard.ts` · Tests: `test/cli.test.js`

---

## Example traces

`examples/` holds 10 small hand-written traces in the standard OpenTelemetry format, each a short story with the exact findings it should produce written inside the file (`expected`). A test checks every one matches exactly, so any change that breaks a checker or adds a false alarm fails straight away. The list is in [`examples/README.md`](../examples/README.md).

```
cd examples
tracegraph analyze .        # 10 traces, 5 findings in 5 issues
```
Running it inside `examples/` keeps its database separate from your TRAIL one.

---

## See it on real data

```
npm run show                                              # a TRAIL trace with a loop, stage by stage
npm run show -- data/trail/benchmarking/data              # every trace: spans -> steps -> findings, then kinds of mistake (fingerprints)
npm run show -- data/trail/benchmarking/data <traceId>    # one trace (first few ID characters are enough)
npm run show -- --args '{"itemId":"Item-001","quantity":1}'   # try reference extraction on your own arguments
npm run show -- --demo-index                              # entity index on a small made-up order conversation
npm run show -- --analyse                                 # whole pipeline on TRAIL, twice, into a throwaway database
```

Stages printed for a trace: 1 spans read from the file → 2 steps → 3 references in tool arguments → 4 entity index → 5 findings → 6 database rows incl. samples (saved in a throwaway database, never yours).
