// Deterministic scale fixture and measured timings. Run with node tools/scale.mjs.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { makeList, compare, loadReview, saveReview } from "../src/files.mjs";
import { batchSize, view, slice } from "../src/view.mjs";
import { pathToFileURL } from "node:url";

function file(path, value) {
  return { path, bytes: Buffer.byteLength(value), sha256: createHash("sha256").update(value).digest("hex") };
}

export function lists() {
  const before = [], after = [];
  for (let i = 0; i < 10000; i++) {
    const label = String(i).padStart(5, "0") + ".txt";
    if (i < 4000) {
      before.push(file("共同/" + label, label));
      after.push(file("共同/" + label, label));
    } else if (i < 6500) {
      before.push(file("正文/" + label, "a" + label));
      after.push(file("正文/" + label, "b" + label));
    } else if (i < 7000) {
      before.push(file("旧目录/" + label, label));
      after.push(file("新目录/" + label, label));
    } else {
      before.push(file("底稿/" + label, "统一图注"));
      after.push(file("图注/" + label, "统一图注"));
    }
  }
  return { left: makeList(before), right: makeList(after) };
}

function measure(fn) {
  for (let i = 0; i < 3; i++) fn();
  const times = Array.from({ length: 11 }, () => {
    const start = performance.now();
    fn();
    return +(performance.now() - start).toFixed(2);
  });
  return { medianMs: [...times].sort((a, b) => a - b)[5], runsMs: times };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { left, right } = lists();
  const result = compare(left, right);
  assert.deepEqual(result.counts, { changed: 2500, moved: 500, missing: 3000, added: 3000, same: 4000 });
  const groups = new Set(result.rows.map(row => row.alternatives).filter(Boolean));
  assert.equal(groups.size, 2);
  const state = view(left, right, result);
  assert.equal(slice(state).items.length, batchSize);
  state.query = "图注/099";
  assert.equal(slice(state).total, 100);
  const reviewed = new Set([1, 1251, 3012, 8999]);
  const data = saveReview(left, right, result, reviewed);
  assert.deepEqual(loadReview(data).reviewed, reviewed);
  const stats = {
    node: process.version, os: process.platform, left: left.files.length, right: right.files.length,
    rows: result.rows.length, pageSize: batchSize, changes: result.changes,
    counts: result.counts, alternativeGroups: groups.size,
    compare: measure(() => compare(left, right)), search: measure(() => slice(state)),
    resume: measure(() => loadReview(data)),
  };
  console.log(JSON.stringify(stats, null, 2));
}
