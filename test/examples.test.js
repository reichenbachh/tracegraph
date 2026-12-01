import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadTraces } from "../dist/trace.js";
import { runCheckers } from "../dist/check.js";
import { checkers } from "../dist/checkers/index.js";

const dir = "examples";
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();

test("there are hand-written examples", () => assert.ok(files.length >= 8));

// Each example states exactly what should be flagged; nothing more, nothing less.
for (const file of files) {
  test(`example ${file}: findings match "expected" exactly`, () => {
    const doc = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const { traces, skipped } = loadTraces([join(dir, file)]);
    assert.deepEqual(skipped, []);
    assert.equal(traces.length, 1);
    const { findings, errors } = runCheckers(traces, checkers);
    assert.deepEqual(errors, []);
    const got = findings.map((f) => ({ checker: f.detectorId, at: f.stepId, message: f.message, evidence: f.evidence }));
    const sort = (xs) => [...xs].sort((a, b) => (a.at + a.checker < b.at + b.checker ? -1 : 1));
    assert.deepEqual(sort(got), sort(doc.expected), doc.description);
  });
}

test("tracegraph analyze examples: whole folder, README ignored", () => {
  const cwd = mkdtempSync(join(tmpdir(), "tg-examples-"));
  const r = spawnSync(process.execPath, [resolve("dist/cli.js"), "analyze", resolve(dir)], { encoding: "utf8", cwd });
  assert.equal(r.status, 0, r.stderr);
  const expected = files.reduce((n, f) => n + JSON.parse(readFileSync(join(dir, f), "utf8")).expected.length, 0);
  assert.match(r.stdout, new RegExp(`Analysed ${files.length} traces \\(0 files skipped\\)`));
  assert.match(r.stdout, new RegExp(`${expected} findings in`));
});
