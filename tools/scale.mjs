// Deterministic scale fixture and measured timings. Run with node tools/scale.mjs.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { makeList, compare, loadReview, saveReview } from "../src/files.mjs";
import { batchSize, reviewView, view, slice } from "../src/view.mjs";
import { openProgress, recheck, saveProgress } from "../src/round.mjs";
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

// Keep the same length and number of files. Rename one of the 3,000
// copies to change the candidate set without changing their contents.
export function redelivery(right) {
  return makeList(right.files.map(entry => {
    const [folder, label] = entry.path.split("/");
    const n = parseInt(label, 10);
    if (folder === "共同" && n < 500) return file(entry.path, "x" + label.slice(1));
    if (folder === "正文" && n < 5000) return file(entry.path, (n < 4500 ? "a" : "c") + label);
    if (n === 7000) return { ...entry, path: "补发/" + label };
    return entry;
  }));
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
  const next = redelivery(right);
  const prior = { left, right, comparison: result, reviewed: new Set(result.rows.slice(0, result.changes).map(r => r.number)) };
  const current = recheck(prior, next);
  const report = reviewView(current);
  const saved = saveProgress(current);
  const bytes = Buffer.byteLength(JSON.stringify(saved));
  assert.equal(current.comparison.delta, 0);
  assert.deepEqual(current.round.counts, { fresh: 501, revised: 6499, stable: 2000, ended: 501 });
  assert.equal(current.reviewed.size, 2000);
  assert.deepEqual(openProgress(saved).reviewed, current.reviewed);
  assert.equal(slice(report).total, 9501);
  report.query = "图注/099";
  assert.equal(slice(report).total, 100);
  const stats = {
    node: process.version, os: process.platform, left: left.files.length, right: right.files.length,
    rows: result.rows.length, pageSize: batchSize, changes: result.changes,
    counts: result.counts, alternativeGroups: groups.size,
    compare: measure(() => compare(left, right)), search: measure(() => slice(state)),
    resume: measure(() => loadReview(data)),
    redelivery: {
      files: next.files.length, counts: current.round.counts, receivedBytes: current.comparison.after.bytes,
      previousBytes: result.after.bytes, inherited: current.reviewed.size, savedBytes: bytes,
      compare: measure(() => recheck(prior, next)),
      search: measure(() => slice(report)),
      resume: measure(() => openProgress(saved)),
    },
  };
  console.log(JSON.stringify(stats, null, 2));
}
