import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { compareText, inline, pageOf, readText } from "../src/text.mjs";
import { textLimit } from "../src/versions.mjs";
import { samples } from "../src/demo.mjs";

const file = data => ({ sha256: createHash("sha256").update(data).digest("hex"), bytes: data.length });
function text(value) {
  const data = Buffer.from(value);
  return readText(file(data), data);
}
const inspect = (a, b) => compareText(text(a), text(b));

test("same-length sample changes highlight a digit or two Chinese characters", () => {
  const csv = "资料/样点表.csv";
  const result = inspect(samples.before[csv], samples.after[csv]);
  const page = pageOf(result, 0, 0);
  assert.equal(page.rows.length, 2);
  assert.ok(page.rows[0].context);
  assert.equal(page.rows[1].left.n, 3);
  assert.deepEqual(page.rows[1].left.runs, ["南湾,1", "5", ""]);
  assert.deepEqual(page.rows[1].right.runs, ["南湾,1", "6", ""]);
  const route = pageOf(inspect(samples.after["路线.md"], samples.redelivery["路线.md"]), 0, 0);
  assert.equal(route.rows[0].left.runs[1], "灯塔");
  assert.equal(route.rows[0].right.runs[1], "码头");
});

test("Unicode sequences, repeated text, embedded markup and adjacent blank lines", () => {
  for (const [a, b] of [["👨🏽‍🚀", "👩🏽‍🚀"], ["e\u0301", "é"], ["🇬🇧", "🇨🇦"], ["कि", "कु"], ["한", "한"]]) {
    assert.deepEqual(inline("a" + a + "b", "a" + b + "b"), [["a", a, "b"], ["a", b, "b"]]);
  }
  assert.deepEqual(inline("aaba", "baa").map(r => r.join("")), ["aaba", "baa"]);
  assert.equal(pageOf(inspect("", "<img>"), 0, 0).rows[0].right.runs[1], "<img>");
  assert.equal(pageOf(inspect("\n\n", ""), 0, 0).rows[1].left.n, 2);
  assert.deepEqual(inspect("甲\n", "甲\n").chunks, []);
});

test("UTF-8 mark, newline conversions, final separators, and content remain distinct", () => {
  const r = inspect("A\r\nB\r\nC\r\nD", "\ufeffA\nB\nK\nD\r");
  assert.deepEqual(r.counts, { before: 4, after: 4, removed: 1, added: 1, endings: 3 });
  assert.deepEqual(r.chunks.map(c => c.kind), ["bom", "format", "text", "format"]);
  assert.deepEqual(pageOf(r, 0, 0).bom, [false, true]);
  assert.equal(pageOf(r, 1, 0).rows[0].left.end, "CRLF");
  assert.equal(pageOf(r, 2, 0).rows[0].right.runs[1], "K");
  assert.equal(pageOf(r, 3, 0).rows[0].right.end, "CR");
  assert.equal(inspect("\ufeff", "").chunks[0].kind, "bom");
  assert.equal(inspect("A\n", "A").chunks[0].kind, "format");
});

test("one page of a long replacement keeps original line numbers and both neighbors", () => {
  const left = "第一行\n" + "旧版\n".repeat(10) + "结束";
  const right = "第一行\n" + "再版\n".repeat(16) + "结束";
  const result = inspect(left, right);
  assert.equal(result.chunks.length, 1);
  assert.equal(pageOf(result, 0, 0).pages, 3);
  const rows = [0, 1, 2].flatMap(i => pageOf(result, 0, i).rows);
  for (const [side, source] of [["left", left], ["right", right]]) {
    const values = rows.map(v => v[side]).filter(Boolean);
    assert.equal(values.map(v => v.runs.join("")).join("\n"), source);
    for (const [i, entry] of values.entries()) assert.equal(entry.n, i + 1);
  }
  assert.equal(rows.filter(r => r.context).length, 2);
});

test("only matching originals can be opened, and binary data stays out of the text view", () => {
  const data = Buffer.from("old");
  assert.throws(() => readText(file(data), Buffer.from("new")), /清单/);
  assert.throws(() => text(Buffer.from([0xff, 0xd8])), /UTF-8/);
  assert.throws(() => text("one\0two"), /二进制/);
  assert.throws(() => text("x".repeat(textLimit + 1)), /MiB/);
  assert.throws(() => text("\r".repeat(32769)), /32,768/);
  assert.throws(() => text("界".repeat(4097)), /4,096/);
  assert.equal(text("a".repeat(4096)).lines[0].length, 4096);
});

test("displayed edits reconstruct every pair of 104 small UTF-8 files byte for byte", () => {
  const inputs = new Set([""]);
  const parts = ["", "甲", "乙"];
  for (const first of parts) for (const eol of ["\n", "\r\n", "\r"]) {
    for (const last of parts) for (const end of ["", "\n"]) inputs.add(first + eol + last + end);
  }
  const cases = [...inputs].flatMap(s => [s, "\ufeff" + s]);
  const chars = { LF: "\n", CRLF: "\r\n", CR: "\r", "无换行": "" };
  for (const left of cases) for (const right of cases) {
    const base = text(left);
    const comparison = compareText(base, text(right));
    let mark = base.bom;
    const output = [];
    let start = 0;
    function copy(until) {
      while (start < until) {
        output.push(base.lines[start] + base.endings[start]);
        start++;
      }
    }
    for (const [i, change] of comparison.chunks.entries()) {
      const page = pageOf(comparison, i, 0);
      if (page.kind === "bom") {
        mark = page.bom[1];
        continue;
      }
      copy(change.a);
      for (const row of page.rows) {
        if (!row.context && row.right) output.push(row.right.runs.join("") + chars[row.right.end]);
      }
      start = change.endA;
    }
    copy(base.lines.length);
    assert.equal((mark ? "\ufeff" : "") + output.join(""), right);
  }
  // A lone CR followed by an empty line and LF is also a single CRLF.
  assert.equal(cases.length, 104);
});

test("filtering a table with 29,997 line ending changes retains all three edited values", () => {
  const edits = [125, 14999, 29983];
  const source = Array.from({ length: 30000 }, (_, i) => (i + 1) + ",南湾,15");
  const copy = source.map((s, i) => edits.includes(i + 1) ? s.slice(0, -1) + "6" : s);
  const result = inspect(source.join("\r\n") + "\r\n", copy.join("\n") + "\n");
  assert.equal(result.counts.endings, 29997);
  for (const [i, n] of edits.entries()) {
    const view = pageOf(result, i, 0, true);
    assert.equal(view.rows[0].right.n, n);
    assert.equal(view.rows[0].left.runs[1], "5");
    assert.equal(view.rows[0].right.runs[1], "6");
    assert.equal(view.total, 3);
    assert.equal(view.absolute, 2 * i + 1);
    assert.equal(view.nextText, i);
  }
});
