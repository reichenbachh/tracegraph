import type { IssueView, latestRun } from "./db.js";
import type { Sample } from "./group.js";
import { kindLabel, runLine, stepText } from "./browse.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The dashboard as two static files: dashboard.html (data baked in) and dashboard.css.
 * No JavaScript: issues expand with native <details>. No server, no CDN; opens offline anywhere.
 */
export function renderDashboard(issues: IssueView[], run: ReturnType<typeof latestRun>): { html: string; css: string } {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TraceGraph</title>
<link rel="stylesheet" href="dashboard.css">
</head>
<body>
<header>
  <h1>TraceGraph</h1>
  <p>${esc(runLine(run))} · ${issues.length} issues${run ? ` · source <code>${esc(run.source)}</code>` : ""}</p>
  <p class="legend"><span class="flag">flagged step</span> <span class="ev">evidence</span> <span class="err">error</span></p>
</header>
<main>
${issues.length ? issues.map(issueHtml).join("\n") : "<p>No issues found. Run <code>tracegraph analyze &lt;file-or-folder&gt;</code>.</p>"}
</main>
</body>
</html>
`;
  return { html, css: CSS };
}

function issueHtml(i: IssueView, n: number): string {
  return `<details>
<summary><span class="n">${n + 1}</span><span class="count">${i.count}</span><span class="checker">${esc(i.detector_id)}</span><span class="tpl">${esc(i.template)}</span></summary>
<div class="issue">
  <p class="meta">first seen ${esc(i.first_seen.slice(0, 10))} · last seen ${esc(i.last_seen.slice(0, 10))} · fingerprint <code>${esc(i.fingerprint)}</code> · ${esc(i.label)}</p>
  <p>Example: ${esc(i.example)}</p>
  ${i.samples.map((s, k) => sampleHtml(s, k, i.samples.length)).join("\n") || "<p class=\"meta\">No sample traces saved.</p>"}
</div>
</details>`;
}

function sampleHtml(s: Sample, k: number, total: number): string {
  const rows = s.steps.map((st) => {
    if ("skipped" in st) return `<li class="skip">… ${st.skipped} steps skipped …</li>`;
    const cls = s.highlight.includes(st.id) ? "flag" : s.evidence.includes(st.id) ? "ev" : st.error ? "err" : "";
    return `<li${cls ? ` class="${cls}"` : ""}><span class="pos">#${st.position}</span><span class="kind">${esc(kindLabel(st))}</span><span class="what">${esc(stepText(st))}${
      st.error ? `<span class="error">✖ ${esc(st.error)}</span>` : ""}</span></li>`;
  });
  return `<h3>Trace <code>${esc(s.traceId)}</code> <span class="meta">sample ${k + 1} of ${total}</span></h3>\n<ol class="timeline">\n${rows.join("\n")}\n</ol>`;
}

const CSS = `:root { color-scheme: light dark; --bg: #fff; --fg: #1d1d1f; --muted: #6e6e73; --line: #e5e5ea;
  --flag: #d70015; --flag-bg: #ffe5e7; --ev: #a05a00; --ev-bg: #fff4d6; --err: #d70015; }
@media (prefers-color-scheme: dark) { :root { --bg: #161618; --fg: #f2f2f7; --muted: #98989d; --line: #2c2c2e;
  --flag: #ff6961; --flag-bg: #3a1214; --ev: #ffd60a; --ev-bg: #332b00; --err: #ff6961; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, sans-serif; }
header, main { max-width: 1100px; margin: 0 auto; padding: 16px 20px; }
h1 { margin: 0 0 4px; font-size: 20px; }
h3 { font-size: 13px; margin: 18px 0 6px; }
header p { margin: 2px 0; color: var(--muted); }
code { font: 12px ui-monospace, monospace; }
.legend span { margin-right: 12px; padding: 1px 6px; border-radius: 4px; font-size: 12px; }
.legend .flag, li.flag { background: var(--flag-bg); color: var(--flag); }
.legend .ev, li.ev { background: var(--ev-bg); color: var(--ev); }
.legend .err { color: var(--err); }
details { border-top: 1px solid var(--line); }
summary { display: flex; gap: 14px; padding: 10px 4px; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary::before { content: "▸"; color: var(--muted); }
details[open] summary::before { content: "▾"; }
summary .n { color: var(--muted); width: 2ch; text-align: right; }
summary .count { font-weight: 600; width: 5ch; text-align: right; font-variant-numeric: tabular-nums; }
summary .checker { color: var(--muted); width: 14ch; }
summary .tpl { flex: 1; }
.issue { padding: 0 4px 16px 4px; }
.meta { color: var(--muted); font-size: 12px; }
.timeline { list-style: none; margin: 0; padding: 0; font: 12px/1.4 ui-monospace, monospace; }
.timeline li { display: grid; grid-template-columns: 5ch 24ch 1fr; gap: 10px; padding: 3px 6px; border-radius: 4px; }
.timeline li.skip { display: block; color: var(--muted); padding-left: 6ch; }
.timeline .pos, .timeline .kind { color: var(--muted); }
.timeline li.flag .pos, .timeline li.flag .kind, .timeline li.ev .pos, .timeline li.ev .kind { color: inherit; font-weight: 600; }
.timeline .what { overflow-wrap: anywhere; }
.timeline .error { display: block; color: var(--err); }
`;
