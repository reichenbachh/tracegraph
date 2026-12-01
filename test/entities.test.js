import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { extractReferences, matchKey } from "../dist/entities.js";
import { loadTraces } from "../dist/trace.js";

const values = (args) => extractReferences(args).map((r) => `${r.type}:${r.value}@${r.path}`);

test("order example: the ID is a reference, the quantity is not", () => {
  assert.deepEqual(values({ itemId: "Item-001", quantity: 1 }), ["id:Item-001@itemId"]);
});

test("URLs, file paths and IDs found at any depth, including arrays", () => {
  assert.deepEqual(values({ a: { b: [{ link: "https://x.com/p" }, "data/report.pdf"] }, order: { id: "ORD-77" } }), [
    "url:https://x.com/p@a.b.0.link", "path:data/report.pdf@a.b.1", "id:ORD-77@order.id",
  ]);
});

test("ID shapes recognised without a key hint", () => {
  assert.deepEqual(values(["ORD-123", "INV_0042", "3f2b8c1e-9d4a-4b6f-8e2a-1c3d5e7f9a0b"]).map((v) => v.split("@")[0]), [
    "id:ORD-123", "id:INV_0042", "id:3f2b8c1e-9d4a-4b6f-8e2a-1c3d5e7f9a0b",
  ]);
});

test("key names mark references: order_id, userId, file_path, image_url", () => {
  assert.deepEqual(values({ order_id: 98231, userId: "u_x9", file_path: "notes.txt", image_url: "cdn.x.com/a.png" }), [
    "id:98231@order_id", "id:u_x9@userId", "path:notes.txt@file_path", "url:cdn.x.com/a.png@image_url",
  ]);
});

test("free text, short values and plain words are NOT references", () => {
  assert.deepEqual(values({
    query: "NeurIPS 2022 accepted papers",   // search query (has spaces)
    search_string: "veterinarian",           // plain word
    answer: "33149",                          // plain number, no ID key
    product: "apple",
    flag: true, n: 5, lang: "en",
  }), []);
});

test("real TRAIL tool calls", () => {
  // visit_page / inspect_file_as_text / web_search / final_answer, as smolagents records them
  assert.deepEqual(values({ args: [], kwargs: { url: "https://openreview.net/group?id=NeurIPS.cc/2022/Conference" } }),
    ["url:https://openreview.net/group?id=NeurIPS.cc/2022/Conference@kwargs.url"]);
  assert.deepEqual(values({ args: [], kwargs: { file_path: "data/gaia/validation/bec74516.jsonld" } }),
    ["path:data/gaia/validation/bec74516.jsonld@kwargs.file_path"]);
  assert.deepEqual(values({ args: [], kwargs: { query: "LibreText Introductory Chemistry" } }), []);
  assert.deepEqual(values({ args: ["33149"], kwargs: {} }), []);
});

const trail = "data/trail/benchmarking/data";
test("TRAIL: only tools that take URLs or files produce references", { skip: !existsSync(trail) }, () => {
  const tools = new Set();
  let count = 0;
  for (const t of loadTraces([trail]).traces)
    for (const s of t.steps) if (s.kind === "tool") {
      const refs = extractReferences(s.args);
      count += refs.length;
      if (refs.length) tools.add(s.tool);
    }
  assert.equal(count, 131);
  assert.deepEqual([...tools].sort(), ["find_archived_url", "inspect_file_as_text", "visit_page", "visualizer"]);
});

// ---- matchKey (6.2)

test("matchKey: different spellings of the same thing match", () => {
  const same = (type, ...vs) => assert.equal(new Set(vs.map((v) => matchKey(v, type))).size, 1, vs.join(" vs "));
  same("id", "ORD-123", "ord-123", ' "ORD-123" ');
  same("url", "https://a.com/x/", "http://a.com/x", "https://www.A.com/x#top", "a.com/x", "https://a.com:443/x");
  same("url", "https://en.wikipedia.org/wiki/Mercedes_Sosa", "https://en.wikipedia.org/wiki/Mercedes_Sosa#Studio_albums");
  same("path", "data/report.pdf", "./data/report.pdf", "data\\report.pdf", " 'data/report.pdf' ");
});

test("matchKey: different things never collapse", () => {
  const differ = (type, a, b) => assert.notEqual(matchKey(a, type), matchKey(b, type), `${a} vs ${b}`);
  differ("id", "ORD-123", "ORD-1234");
  differ("url", "https://a.com/Page", "https://a.com/page");          // path case kept
  differ("url", "https://a.com/forum?id=1", "https://a.com/forum?id=2"); // query kept
  differ("url", "https://a.com/x", "https://b.com/x");
  differ("url", "https://a.com/x", "https://a.com/x/y");
  differ("path", "Data/Report.pdf", "data/report.pdf");                  // file names can be case-sensitive
});

test("TRAIL: 107 distinct reference values give 106 keys (only the #fragment pair merges)", { skip: !existsSync(trail) }, () => {
  const refs = loadTraces([trail]).traces.flatMap((t) => t.steps.filter((s) => s.kind === "tool").flatMap((s) => extractReferences(s.args)));
  assert.equal(new Set(refs.map((r) => r.value)).size, 107);
  assert.equal(new Set(refs.map((r) => matchKey(r.value, r.type))).size, 106);
});
