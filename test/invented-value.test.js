import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { inventedValue } from "../dist/checkers/invented-value.js";
import { checkers } from "../dist/checkers/index.js";
import { loadTraces } from "../dist/trace.js";

let n = 0;
const msg = (text) => ({ id: `m${++n}`, spanId: `m${n}`, kind: "message", role: "user", text });
const tool = (name, args, result) => ({ id: `t${++n}`, spanId: `t${n}`, kind: "tool", tool: name, args, ...(result !== undefined && { result }) });
const check = (...steps) => inventedValue.run({ id: "t", steps }, {});

test("made-up ID flagged at its first use; ID from the user not flagged", () => {
  const order = tool("placeOrder", { itemId: "Item-007" });
  const findings = check(msg("Place an order for Item-001"), tool("placeOrder", { itemId: "Item-001" }), order);
  assert.deepEqual(findings, [{
    detectorId: "invented-value", traceId: "t", stepId: order.id,
    message: "placeOrder used Item-007, never seen earlier", evidence: [], tool: "placeOrder",
  }]);
});

test("value from an earlier tool result is not flagged", () => {
  assert.deepEqual(check(
    tool("searchOrders", { customer: "sam" }, [{ orderId: "ORD-55" }]),
    tool("refund", { orderId: "ORD-55" }),
  ), []);
});

test("only the first use is flagged, not every repeat", () => {
  assert.equal(check(tool("refund", { orderId: "ORD-9" }), tool("refund", { orderId: "ORD-9" })).length, 1);
});

test("allowlisted constants are not flagged", () => {
  assert.deepEqual(check(tool("visit_page", { url: "http://localhost:3000/health" }), tool("visit_page", { url: "https://example.com/docs" })), []);
});

test("mangled URL: evidence points at the closest URL on the same site that was given", () => {
  const search = tool("web_search", { query: "graveyard" }, "[Graveyard](https://www.benjerry.com/flavors/flavor-graveyard)");
  const visitGiven = tool("visit_page", { url: "https://www.benjerry.com/flavors/flavor-graveyard" });
  const [f] = check(search, visitGiven, tool("find_archived_url", { url: "https://www.benjerry.com/flavor-graveyard" }));
  assert.equal(f.message, "find_archived_url used https://www.benjerry.com/flavor-graveyard, never seen earlier");
  assert.deepEqual(f.evidence, [search.id]);
});

test("registered with the other checkers", () => {
  assert.deepEqual(checkers.map((c) => c.id), ["loop", "invented-value"]);
});

const trail = "data/trail/benchmarking/data";
test("TRAIL: 20 findings, including the known inventions", { skip: !existsSync(trail) }, () => {
  const findings = loadTraces([trail]).traces.flatMap((t) => inventedValue.run(t, {}));
  assert.equal(findings.length, 20);
  const msgs = findings.map((f) => f.message);
  for (const v of ["Greetham_Uncoupled_2008.pdf", "github.com/numpy/numpy/issues/9533/timeline", "www.benjerry.com/flavor-graveyard", "05MAY2019.pdf"])
    assert.ok(msgs.some((m) => m.includes(v)), v);
  assert.ok(!msgs.some((m) => m.includes("forum?id=09QFnDWPF8")), "relative link on the page counts as given");
});
