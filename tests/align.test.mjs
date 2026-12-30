import { test } from "node:test";
import assert from "node:assert/strict";
import { align } from "../src/align.mjs";

// Independent scalar dynamic program for the maximum matching length.
function longest(left, right) {
  let previous = new Uint32Array(right.length + 1);
  for (const token of left) {
    const next = new Uint32Array(previous.length);
    for (let j = 0; j < right.length; j++) {
      next[j + 1] = token === right[j] ? 1 + previous[j] : Math.max(next[j], previous[j + 1]);
    }
    previous = next;
  }
  return previous.at(-1);
}

function verify(a, b) {
  const matches = align(a, b);
  let i = -1, j = -1;
  for (const [x, y] of matches) {
    assert.ok(i < x && j < y && x < a.length && y < b.length);
    assert.equal(a[x], b[y]);
    i = x;
    j = y;
  }
  assert.equal(matches.length, longest(a, b));
}

test("ordered matches are optimal on all 132,496 pairs of short inputs", () => {
  let cases = [[]];
  for (let n = 0; n < 5; n++) {
    cases = [[], ...cases.flatMap(list => ["灯", "塔", "码"].map(c => [...list, c]))];
  }
  assert.equal(cases.length, 364);
  for (const a of cases) for (const b of cases) verify(a, b);
});

test("packed rows match scalar lengths around word boundaries and on dense and sparse mixtures", () => {
  let seed = 4567;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 10;
  const values = (n, base) => Array.from({ length: n }, () => random() % base);
  for (const n of [31, 32, 33, 63, 64, 65, 127, 128, 129, 255, 256, 257, 1073]) {
    for (const base of [2, 3, 5, 11, 27, 256]) {
      const a = values(n, base), b = values(n + random() % 61, base);
      verify(a, b);
      verify(b, a);
      verify([-1, ...a, 0], [0, ...a, -1]);
    }
  }
});

test("matching dense duplicates needs no quadratic backtracking table", () => {
  const a = new Array(32768).fill("a");
  const b = a.slice();
  a[0] = b[b.length - 1] = "b";
  const matches = align(a, b);
  assert.equal(matches.length, a.length - 1);
  assert.deepEqual(matches[0], [1, 0]);
  assert.deepEqual(matches.at(-1), [32767, 32766]);
});
