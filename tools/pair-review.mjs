// Run tools/scale-baseline.mjs first. It extracts the 1.1 modules from Git.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { lists, redelivery } from "./scale.mjs";
import { compare, makeList, reportCsv } from "../src/files.mjs";
import { recheck, openProgress, saveProgress } from "../src/round.mjs";
import { roundCsv } from "../src/round-report.mjs";

const base = resolve(process.argv[2] ?? ".preview/reader-comparison", "v1.1");
const oldFiles = await import(pathToFileURL(resolve(base, "files.mjs")));
const oldRound = await import(pathToFileURL(resolve(base, "round.mjs")));
const oldReport = await import(pathToFileURL(resolve(base, "round-report.mjs")));

let seed = 9285;
function random(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
}
function list(paths, space, keep) {
  const files = [];
  for (const path of paths) {
    if (random(10) >= keep) continue;
    const n = random(space);
    files.push({ path, bytes: n % 9, sha256: n.toString(16).padStart(64, "0") });
  }
  for (let i = files.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [files[i], files[j]] = [files[j], files[i]];
  }
  return makeList(files);
}

const replay = { cases: 320, files: 0, rows: 0, events: 0, reports: 0 };
const labels = ["目录", "A", "a", "תיקייה", "آ", "★", "a\u0301", "a a", "A🔎", "20"];
for (let run = 0; run < replay.cases; run++) {
  const paths = Array.from({ length: 3 + random(483) }, (_, i) =>
    labels[random(labels.length)] + "/" + i + "-" + random(37) + ".txt");
  const space = [1, 2, 5, 25, 71, 1031][random(6)];
  const [left, right, next] = Array.from({ length: 3 }, () => list(paths, space, random(10) + 1));
  replay.files += left.files.length + right.files.length + next.files.length;
  const comparison = compare(left, right);
  const previous = oldFiles.compare(left, right);
  assert.deepEqual(comparison, previous);
  const reviewed = new Set(comparison.rows.filter(r => r.status !== "same" && random(3) > 0).map(r => r.number));
  const fresh = recheck({ left, right, comparison, reviewed }, next);
  const historical = oldRound.recheck({ left, right, comparison: previous, reviewed }, next);
  assert.deepEqual(fresh, historical);
  replay.rows += fresh.comparison.rows.length;
  replay.events += Object.values(fresh.round.counts).reduce((n, x) => n + x, 0);
  assert.deepEqual(saveProgress(fresh), oldRound.saveProgress(historical));
  const restored = openProgress(JSON.parse(JSON.stringify(oldRound.saveProgress(historical))));
  assert.deepEqual(restored, fresh);
  for (const withNames of [false, true]) {
    assert.equal(roundCsv(restored, withNames), oldReport.roundCsv(historical, withNames));
    assert.equal(reportCsv(restored.comparison, restored.reviewed, withNames),
      oldFiles.reportCsv(historical.comparison, historical.reviewed, withNames));
    replay.reports += 2;
  }
}

const { left, right } = lists();
const comparison = compare(left, right);
const reviewed = new Set(comparison.rows.slice(0, comparison.changes).map(r => r.number));
const state = { left, right, comparison, reviewed };
const next = redelivery(right);
const expected = oldRound.recheck(state, next);
const csv = oldReport.roundCsv(expected, true);
const history = oldRound.saveProgress(expected);
const versions = { v11: oldRound.recheck, v12: recheck };
const results = { v11: [], v12: [] };
for (let run = -3; run <= 12; run++) {
  const order = Object.keys(versions);
  for (const id of run % 2 ? order : order.reverse()) {
    const start = performance.now();
    const result = versions[id](state, next);
    const elapsed = performance.now() - start;
    assert.equal(roundCsv(result, true), csv);
    assert.deepEqual(saveProgress(result), history);
    if (run > 0) results[id].push(+elapsed.toFixed(3));
  }
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[5] + sorted[6]) / 2;
}
const ms = Object.fromEntries(Object.entries(results).map(([id, values]) => [id, median(values)]));
console.log(JSON.stringify({ node: process.version, replay, files: next.files.length, ms, results }, null, 2));
