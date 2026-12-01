import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { buildEntityIndex } from "../dist/entities.js";
import { loadTraces } from "../dist/trace.js";

let n = 0;
const msg = (text, role = "user") => ({ id: `m${++n}`, spanId: `m${n}`, kind: "message", role, text });
const ai = (text) => ({ id: `a${++n}`, spanId: `a${n}`, kind: "llm", text, toolCalls: [] });
const tool = (name, args, result) => ({ id: `t${++n}`, spanId: `t${n}`, kind: "tool", tool: name, args, ...(result !== undefined && { result }) });
/** First sighting role for each used key: { key: "given" | "used" } */
const firstRoles = (...steps) => Object.fromEntries([...buildEntityIndex({ id: "t", steps }).values()].map((e) => [e.key, e.sightings[0].role]));

test("order example: ID from the user is given; a different ID is used first", () => {
  assert.deepEqual(firstRoles(
    msg("Place an order for Item-001 which is an apple"),
    tool("placeOrder", { itemId: "Item-001" }),
    tool("placeOrder", { itemId: "Item-007" }),
  ), { "item-001": "given", "item-007": "used" });
});

test("value from an earlier tool result is given", () => {
  assert.deepEqual(firstRoles(
    tool("web_search", { query: "whitney accession 2022.128" }, "1. [Record](https://whitney.org/collection/works/65848)"),
    tool("visit_page", { url: "https://whitney.org/collection/works/65848" }),
  ), { "whitney.org/collection/works/65848": "given" });
});

test("a tool's own result can't explain its own arguments", () => {
  assert.deepEqual(firstRoles(tool("lookup", { orderId: "ORD-9" }, { orderId: "ORD-9", status: "ok" })), { "ord-9": "used" });
});

test("the AI's own text does not count as given", () => {
  assert.deepEqual(firstRoles(
    ai("I'll assume the file is Greetham_Uncoupled_2008.pdf"),
    tool("inspect_file_as_text", { file_path: "Greetham_Uncoupled_2008.pdf" }),
  ), { "Greetham_Uncoupled_2008.pdf": "used" });
});

test("item-001 is not found inside item-0012", () => {
  assert.deepEqual(firstRoles(msg("order Item-0012 please"), tool("placeOrder", { itemId: "Item-001" })), { "item-001": "used" });
});

test("a URL given in another spelling still counts (www, http, trailing slash, #section)", () => {
  assert.deepEqual(firstRoles(
    msg("see http://www.Example.com/docs/page/#intro"),
    tool("visit_page", { url: "https://example.com/docs/page" }),
  ), { "example.com/docs/page": "given" });
});

test("a relative path inside a different URL does not count", () => {
  assert.deepEqual(firstRoles(
    tool("web_search", { query: "ben and jerrys graveyard" }, "[Graveyard](https://www.benjerry.com/flavors/flavor-graveyard)"),
    tool("visit_page", { url: "https://www.benjerry.com/flavor-graveyard" }),
  ), { "benjerry.com/flavor-graveyard": "used" });
});

test("a site-relative link on a page counts as giving the full URL", () => {
  assert.deepEqual(firstRoles(
    tool("visit_page", { url: "https://openreview.net/group?id=NeurIPS" }, '<a href="/forum?id=09QFnDWPF8">Paper</a>'),
    tool("visit_page", { url: "https://openreview.net/forum?id=09QFnDWPF8" }),
  ), { "openreview.net/group?id=NeurIPS": "used", "openreview.net/forum?id=09QFnDWPF8": "given" });
});

test("used first, given later: the first sighting stays 'used'; sightings in step order", () => {
  const steps = [tool("placeOrder", { itemId: "ORD-5" }), msg("ORD-5 confirmed"), tool("placeOrder", { itemId: "ORD-5" })];
  const e = buildEntityIndex({ id: "t", steps }).get("ord-5");
  assert.deepEqual(e.sightings.map((s) => `${s.position}:${s.role}`), ["1:used", "2:given", "3:used"]);
  assert.equal(e.sightings[0].role, "used"); // being given later can't excuse the first use
});

const trail = "data/trail/benchmarking/data";
test("TRAIL: index builds fast; known inventions flagged, known given values not", { skip: !existsSync(trail) }, () => {
  const { traces } = loadTraces([trail]);
  const t0 = performance.now();
  const indexes = new Map(traces.map((t) => [t.id, buildEntityIndex(t)]));
  assert.ok(performance.now() - t0 < 1000, "under 1s for all of TRAIL");
  const first = (tid, key) => [...indexes].find(([id]) => id.startsWith(tid))[1].get(key)?.sightings[0].role;
  assert.equal(first("b5576ffc", "Greetham_Uncoupled_2008.pdf"), "used");                  // AI: "assuming we have a local PDF"
  assert.equal(first("915d2c66", "github.com/numpy/numpy/issues/9533/timeline"), "used");  // built by the agent; TRAIL: Resource Not Found
  assert.equal(first("01c57271", "openreview.net/forum?id=09QFnDWPF8"), "given");          // relative link on the page
  assert.equal(first("b1f9b9ba", "benjerry.com/flavor-graveyard"), "used");                // result said /flavors/flavor-graveyard
  let usedFirst = 0;
  for (const idx of indexes.values()) for (const e of idx.values()) if (e.sightings[0].role === "used") usedFirst++;
  assert.equal(usedFirst, 20);
});
