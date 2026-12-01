# Example traces

Small, hand-written agent traces in the standard OpenTelemetry format (OTLP JSON with OpenInference attributes),
the same format a real user's files would be in. Each file says what it's about (`description`) and exactly
what TraceGraph should flag (`expected`); a test checks the findings match exactly.

Try them: `tracegraph analyze examples`

| File | Story | Should flag |
|---|---|---|
| `clean-order.json` | User gives an order ID; the agent looks it up, then refunds it. Nothing wrong. | nothing |
| `invented-order-id.json` | User never gives an order ID; the agent refunds one it made up. | **invented-value** |
| `stuck-loop.json` | A search keeps failing and the agent repeats it unchanged 4 times. | **loop** |
| `retry-once.json` | A tool times out once; the agent retries with the same arguments and it works. Fine. | nothing |
| `scrolling.json` | The agent scrolls a page 3 times; each scroll shows a new part. Progress, not a loop. | nothing |
| `url-from-search.json` | The agent visits a URL a search gave it, spelled slightly differently (http, trailing slash). Fine. | nothing |
| `mangled-url.json` | A search gives /products/blue-mug; the agent visits /blue-mug, which nobody gave it. | **invented-value** |
| `relative-link.json` | A page links to /docs/api with a site-relative link; visiting the full URL is fine. | nothing |
| `assumed-file-loop.json` | The agent assumes a file exists, opens it, and keeps retrying the failure 3 times. Two problems. | **invented-value**, **loop** |
| `allowlisted-localhost.json` | The agent checks a local health endpoint nobody mentioned; localhost is a known constant. Fine. | nothing |
