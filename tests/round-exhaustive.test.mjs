import assert from "node:assert/strict";
import test from "node:test";
import { compare, makeList } from "../src/files.mjs";
import { recheck } from "../src/round.mjs";

// Each of three paths can be absent, contain A, or contain B. The two
// versions have the same size so length alone tells us nothing.
const variants = Array.from({ length: 27 }, (_, n) => {
  const files = [];
  for (const path of ["old/name", "new/name", "标签"]) {
    const version = n % 3;
    if (version) files.push({ path, sha256: String(version).repeat(64), bytes: 3 });
    n = Math.floor(n / 3);
  }
  return makeList(files);
});

const match = (a, b) => a.path === b.path;
const twins = (a, b) => a.sha256 === b.sha256 && a.bytes === b.bytes;
const slot = row => row.before ? "source/" + row.before.path : "extra/" + row.after.path;

// Deliberately enumerate all possible partners. This oracle uses neither
// the comparison's row ordering nor its shared candidate lists.
function byEnumeration(left, right) {
  const missing = left.files.filter(a => !right.files.some(b => match(a, b)));
  const added = right.files.filter(b => !left.files.some(a => match(a, b)));
  const events = {};
  function add(before, after, status, group = []) {
    const record = { before, after, status };
    events[slot(record)] = { record, context: JSON.stringify([record, group]) };
  }
  function partners(item) {
    return [missing.filter(a => twins(item, a)), added.filter(b => twins(item, b))];
  }
  for (const original of left.files) {
    const direct = right.files.find(b => match(original, b));
    if (direct) {
      if (!twins(original, direct)) add(original, direct, "changed");
      continue;
    }
    const [sources, choices] = partners(original);
    if (sources.length === 1 && choices.length === 1) add(original, choices[0], "moved");
    else add(original, undefined, "missing", choices.length ? [sources, choices] : []);
  }
  for (const incoming of added) {
    const [sources, choices] = partners(incoming);
    if (sources.length !== 1 || choices.length !== 1) {
      add(undefined, incoming, "added", sources.length ? [sources, choices] : []);
    }
  }
  return events;
}

test("three snapshots over 27 folders agree with exhaustive pairing in all 19,683 cases", () => {
  let cases = 0;
  for (const left of variants) {
    const snapshots = variants.map(right => {
      const comparison = compare(left, right);
      const reviewed = new Set(comparison.rows.filter(row => row.status !== "same").map(row => row.number));
      const events = byEnumeration(left, right);
      assert.equal(comparison.changes, Object.keys(events).length);
      for (const { before, after, status } of comparison.rows) {
        if (status !== "same") assert.deepEqual(events[slot({ before, after })].record, { before, after, status });
      }
      return { left, right, comparison, reviewed, events };
    });
    for (const prior of snapshots) {
      for (const now of snapshots) {
        const result = recheck(prior, now.right);
        const expected = new Map();
        for (const key of new Set([...Object.keys(prior.events), ...Object.keys(now.events)])) {
          const a = prior.events[key], b = now.events[key];
          expected.set(key, !a ? "fresh" : !b ? "ended" : a.context === b.context ? "stable" : "revised");
        }
        for (const event of Object.values(result.round.groups).flat()) {
          const key = slot(event.now ?? event.last);
          assert.equal(expected.get(key), event.stage);
          assert.equal(event.kept, event.stage === "stable");
          if (event.now) assert.equal(result.reviewed.has(event.now.number), event.kept);
          expected.delete(key);
        }
        assert.equal(expected.size, 0);
        assert.equal(result.reviewed.size, result.round.counts.stable);
        cases++;
      }
    }
  }
  assert.equal(cases, 19683);
});
