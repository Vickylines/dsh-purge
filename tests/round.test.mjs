import assert from "node:assert/strict";
import test from "node:test";
import { makeList, saveReview, compare } from "../src/files.mjs";
import { openProgress, saveProgress, recheck } from "../src/round.mjs";
import { roundCsv, reviewSummary } from "../src/round-report.mjs";
import { sampleFiles } from "../src/demo.mjs";
import { scanFiles } from "../src/scan.mjs";

const [left, right, next] = await Promise.all(["before", "after", "redelivery"].map(name => scanFiles(sampleFiles(name))));
const start = (a, b) => {
  const comparison = compare(a, b);
  return { left: a, right: b, comparison, reviewed: new Set(comparison.rows.filter(r => r.status !== "same").map(r => r.number)) };
};
const compact = entries => makeList(entries.map(([path, content = 1, bytes = 1]) => ({
  path, bytes, sha256: content.toString(16).padStart(64, "0"),
})));
const copy = state => openProgress(JSON.parse(JSON.stringify(saveProgress(state))));

test("same-size redelivery fixes two files and changes pairings without reusing their decisions", () => {
  const first = start(left, right);
  const current = recheck(first, next);
  assert.equal(current.comparison.after.bytes, first.comparison.after.bytes);
  assert.equal(current.comparison.after.count, first.comparison.after.count);
  assert.equal(current.comparison.changes, 6);
  assert.deepEqual(current.round.counts, { fresh: 1, revised: 2, stable: 3, ended: 4 });
  const { fresh, revised, stable, ended } = current.round.groups;
  assert.equal(fresh[0].now.after.path, "资料/潮汐.csv");
  assert.deepEqual(revised.map(event => event.now.status), ["changed", "moved"]);
  assert.equal(revised[0].last.after.bytes, revised[0].now.after.bytes);
  assert.notEqual(revised[0].last.after.sha256, revised[0].now.after.sha256);
  assert.equal(ended.filter(event => event.now?.status === "same").length, 2);
  assert.equal(ended.find(event => event.related).related.before.path, "草稿/南湾图注.txt");
  assert.equal(stable[1].last.number, 4);
  assert.equal(stable[1].now.number, 5);
  assert.deepEqual(current.reviewed, new Set([3, 5, 6]));
  first.reviewed.clear();
  assert.equal(current.round.previous.reviewed.size, 9);
});

test("a different candidate invalidates the entire duplicate group, including identical paths and sizes", () => {
  const source = compact([["a"], ["b"], ["c", 2]]);
  const original = start(source, compact([["x"], ["y"], ["z", 2]]));
  const update = recheck(original, compact([["x"], ["w"], ["z", 2]]));
  assert.deepEqual(update.round.counts, { fresh: 1, revised: 3, stable: 1, ended: 1 });
  assert.deepEqual(update.reviewed, new Set([1]));
  const second = recheck(original, compact([["a"], ["x"], ["y"], ["z", 2]]));
  assert.deepEqual(second.round.counts, { fresh: 0, revised: 3, stable: 1, ended: 1 });
  assert.equal(second.round.groups.ended[0].now.before.path, "a");
  for (const { last, now } of second.round.groups.revised) {
    assert.equal(last.status, now.status);
    assert.ok(!second.reviewed.has(now.number));
  }
});

test("only a complete match can carry a checkmark across scans", () => {
  const first = start(compact([["a"]]), compact([["renamed"], ["other", 7]]));
  first.reviewed.delete(2);
  const current = recheck(first, compact([["renamed"], ["other", 7]]));
  assert.deepEqual(current.reviewed, new Set([1]));
  assert.deepEqual(recheck(first, compact([["renamed", 1, 2], ["more", 8]])).reviewed, new Set());
  assert.deepEqual(recheck(first, compact([["renamed-again"], ["other", 7]])).reviewed, new Set());
  assert.equal(copy(recheck(first, first.left)).comparison.changes, 0);
  const empty = compact([]);
  assert.deepEqual(copy(recheck(start(empty, empty), empty)).round.counts, { fresh: 0, revised: 0, stable: 0, ended: 0 });
});

test("an extra becomes a possible move, and an old move becomes a standalone addition", () => {
  const x = compact([["a"], ["b"]]), y = compact([["dest"]]), z = compact([["dest"], ["a"]]);
  const first = recheck(start(x, y), z);
  const paired = first.round.groups.ended.find(e => e.related);
  assert.equal(paired.related.before.path, "b");
  assert.ok(!paired.now);
  const again = recheck(first, y);
  assert.equal(again.round.groups.fresh.length, 2);
  const unpaired = again.round.groups.fresh.find(e => e.related);
  assert.equal(unpaired.related.before.path, "b");
  assert.equal(unpaired.now.status, "added");
  assert.equal(again.reviewed.size, 0);
});

test("save only the last two rounds and keep later manual edits independent from inherited marks", () => {
  const first = start(left, right);
  assert.deepEqual(saveProgress(first), saveReview(left, right, first.comparison, first.reviewed));
  const result = recheck(copy(first), next);
  result.reviewed.delete(3);
  result.reviewed.add(1);
  const restored = copy(result);
  assert.deepEqual(restored, result);
  assert.deepEqual(restored.round.inherited, new Set([3, 5, 6]));
  assert.deepEqual(restored.reviewed, new Set([1, 5, 6]));
  const third = copy(recheck(restored, next));
  assert.deepEqual(third.reviewed, restored.reviewed);
  assert.deepEqual(third.round.previous.right, next);
  assert.equal(third.round.previous.round, undefined);
  assert.deepEqual(Object.keys(saveProgress(third).previous), ["right", "decisions"]);
  assert.equal(saveProgress(third.round.previous).format, "handoff-review/1");
});

test("malformed previous and current reviews fail independently", () => {
  const clean = () => JSON.parse(JSON.stringify(saveProgress(recheck(start(left, right), next))));
  for (const get of [v => v, v => v.previous]) {
    for (const action of [
      v => { delete v.decisions; },
      v => v.decisions.push(v.decisions[0]),
      v => v.decisions.push("unexpected"),
      v => { v.right.files[0].path = "../x"; },
    ]) {
      const data = clean();
      action(get(data));
      assert.throws(() => openProgress(data));
    }
  }
  assert.throws(() => openProgress({ ...clean(), format: "handoff-review/3" }));
});

test("round reports account for dropped additions, escape formulas and omit filenames by default", () => {
  const state = recheck(start(left, right), next);
  const text = reviewSummary(state);
  assert.match(text, /本次出现 1，再次变化 2，保持原样 3，不再单列 4/);
  const report = roundCsv(state);
  assert.equal(report.trimEnd().split("\r\n").length, 11);
  assert.ok(report.includes("归入路径变化"));
  for (const f of [left, right, next].flatMap(list => list.files)) {
    assert.ok(!report.includes(f.path) && !text.includes(f.path) && !report.includes(f.sha256));
  }
  const tricky = recheck(start(compact([["=formula"]]), compact([["+alias"]])), compact([["@name"]]));
  assert.match(roundCsv(tricky, true), /"'=formula".*"'\+alias".*"'@name"/);
  assert.ok(roundCsv(state, true).includes("草稿/南湾图注.txt"));
});
