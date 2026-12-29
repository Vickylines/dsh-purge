import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { compare, makeList, loadReview, parseList, pathOf, saveReview, reportCsv, summaryText } from "../src/files.mjs";
import { view, swap, slice, size } from "../src/view.mjs";
import { sampleFiles } from "../src/demo.mjs";
import { scanFiles, chunk } from "../src/scan.mjs";

export const file = (path, data = path) => ({
  path, bytes: Buffer.byteLength(data), sha256: createHash("sha256").update(data).digest("hex"),
});
const before = await scanFiles(sampleFiles("before"));
const after = await scanFiles(sampleFiles("after"));

test("two folders with ten files can have nine differences", () => {
  const result = compare(before, after);
  assert.deepEqual(result.counts, { changed: 2, moved: 1, added: 3, missing: 3, same: 4 });
  assert.equal(result.changes, 9);
  assert.equal(result.delta, 12);
  assert.equal(result.before.count, 10);
  assert.equal(result.after.count, 10);
  assert.equal(result.rows.length, 13);
  assert.equal(result.after.notices, 2);
  assert.equal(result.before.notices, 1);
  const edit = result.rows.find(row => row.before?.path === "资料/样点表.csv");
  assert.equal(edit.delta, 0);
  assert.equal(edit.status, "changed");
  assert.notEqual(edit.before.sha256, edit.after.sha256);
});

test("pair paths first and accept only unique content moves", () => {
  const source = makeList([file("a", "abc"), file("b", "abc"), file("c", "abc"), file("f", "1")]);
  const target = makeList([file("a", "abc"), file("x", "abc"), file("e", "1"), file("f", "2")]);
  const result = compare(source, target);
  assert.equal(result.counts.moved, 0);
  assert.equal(result.counts.changed, 1);
  assert.equal(result.counts.same, 1);
  const extra = result.rows.find(item => item.after?.path === "x");
  assert.equal(extra.status, "added");
  assert.deepEqual(extra.alternatives.map(entry => entry.path), ["b", "c"]);
  const moved = compare(makeList([file("b", "abc")]), makeList([file("x", "abc")]));
  assert.equal(moved.rows[0].status, "moved");
});

test("duplicate groups keep linear references and deterministic order", () => {
  const n = 3000;
  const content = file("shared", "same");
  const records = prefix => Array.from({ length: n }, (_, i) => ({ ...content, path: prefix + i }));
  const result = compare(makeList(records("old").reverse()), makeList(records("new")));
  assert.equal(result.rows.length, n * 2);
  assert.equal(result.rows[0].before.path, "old0");
  assert.equal(result.rows[0].alternatives.length, n);
  assert.equal(result.rows[0].alternatives, result.rows[n - 1].alternatives);
  assert.equal(result.counts.moved, 0);
});

test("treat canonically equivalent names consistently without collapsing case", () => {
  assert.equal(pathOf("cafe\u0301/document"), "café/document");
  assert.throws(() => makeList([file("é"), file("e\u0301")]), /重复/);
  assert.doesNotThrow(() => makeList([file("A"), file("a"), file("__proto__")]));
  assert.deepEqual(makeList([file("b"), file("a")]), makeList([file("a"), file("b")]));
});

test("reject absolute paths, ambiguous segments and display controls", () => {
  for (const p of ["", ".", "..", "/x", "D:relative", "\\\\host\\a", "file\\a", "foo//a", "file/../b",
    "a/./b", "x/ ", "a\u202ef", "a\0b", "x\ny", "\ud800", true]) {
    assert.throws(() => pathOf(p));
  }
  assert.equal(pathOf("资料/名称 <2026>.csv"), "资料/名称 <2026>.csv");
});

test("validate list format, sizes and SHA-256 while copying only expected fields", () => {
  const source = makeList([file("p")]);
  const valid = source.files[0];
  const invalid = [
    { format: "other" }, { algorithm: "other" }, { files: null }, { ignored: null },
    { ignored: { generated: 1, personal: 1, link: -1 } },
    ...[null, {}, { bytes: -1 }, { bytes: 0.5 }, { bytes: 2 ** 55 }, { sha256: "zz" },
      { path: ".env" }].map(update => ({ files: update && Object.keys(update).length ? [{ ...valid, ...update }] : [update] })),
  ];
  for (const change of invalid) assert.throws(() => parseList({ ...source, ...change }));
  assert.throws(() => makeList([valid, { ...valid, path: "z", bytes: 8 }]), /文件长度/);
  const huge = { ...valid, bytes: Number.MAX_SAFE_INTEGER };
  assert.throws(() => makeList([huge, file("other")]));
  assert.deepEqual(parseList({ ...source, hint: "ignore", files: [{ ...valid, privateNote: "secret" }] }), source);
});

test("empty sets are valid in either direction", () => {
  const empty = makeList([]);
  assert.equal(compare(empty, empty).changes, 0);
  assert.equal(compare(empty, before).counts.added, 10);
  assert.equal(compare(before, empty).counts.missing, 10);
  assert.equal(view(before, before).filter, "same");
  assert.equal(slice(view(before)).items.length, 10);
  assert.equal(slice(view()).page, 0);
});

test("progress survives serialization, and refuses an unrelated file version", () => {
  const result = compare(before, after);
  const saved = saveReview(before, after, result, new Set([1, 3, 9]));
  const roundTrip = loadReview(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(roundTrip.reviewed, new Set([1, 3, 9]));
  const broken = structuredClone(saved);
  const first = broken.right.files.findIndex(item => item.path === result.rows[0].after.path);
  broken.right.files[first] = file(broken.right.files[first].path, "different");
  assert.throws(() => loadReview(broken), /冲突/);
  assert.throws(() => loadReview({ ...saved, decisions: [saved.decisions[0], saved.decisions[0]] }));
  assert.throws(() => loadReview(before));
});

test("swapping folders reverses missing and added without losing decisions", () => {
  const state = view(before, after);
  state.reviewed = new Set([1, 3, 4, 5, 9]);
  const reversed = swap(state);
  assert.equal(reversed.comparison.delta, -12);
  assert.equal(reversed.reviewed.size, 5);
  assert.deepEqual(swap(reversed).reviewed, state.reviewed);
});

test("filter by either path, a digest prefix or review state", () => {
  const state = view(before, after);
  assert.equal(slice(state).total, 9);
  state.query = "图片/";
  assert.equal(slice(state).items[0].status, "moved");
  state.query = "地图/";
  assert.equal(slice(state).total, 1);
  state.query = state.rows[0].before.sha256.slice(0, 12).toUpperCase();
  assert.equal(slice(state).total, 1);
  state.pending = true;
  state.reviewed.add(1);
  assert.equal(slice(state).total, 0);
  state.query = "";
  state.filter = "changed";
  assert.equal(slice(state).total, 1);
});

test("page numbers realign after reviewing the last item on a page", () => {
  const many = makeList(Array.from({length:101},(_,i)=>file("a" + i)));
  const state = view(many, makeList([]));
  state.page = 2;
  assert.equal(slice(state).items.length, 1);
  state.pending = true;
  state.reviewed.add(101);
  assert.equal(slice(state).page, 1);
  assert.equal(slice(state).items.length, 50);
  assert.equal(size(1023), "1023 字节");
  assert.equal(size(1024), "1 KiB");
});

test("the default report excludes paths and digests. Detailed CSV quotes formula prefixes", () => {
  const unsafe = [file(" =link"), file("+sheet"), file("-d"), file("@id"), file('note,"x"'), file("＝sum")];
  const result = compare(makeList(unsafe), makeList([]));
  const anonymous = reportCsv(result);
  const detail = reportCsv(result, new Set([1]), true);
  const plain = summaryText(result);
  for (const f of unsafe) {
    for (const text of [anonymous, plain]) {
      assert.ok(!text.includes(f.sha256) && !text.includes(f.path));
    }
    assert.ok(detail.includes(f.sha256));
  }
  for (const name of [" =link", "+sheet", "-d", "@id", "＝sum"]) assert.ok(detail.includes("\"'" + name + "\""));
  assert.ok(detail.includes('"note,""x"""'));
  assert.ok(detail.includes('"已核对"'));
  assert.ok(detail.includes('"-6"'));
  assert.equal(anonymous.split("\r\n").length, unsafe.length + 2);
});

test("exclude private items before reading bytes and count one omitted subtree once", async () => {
  const data = ["root/.env", "root/.ssh/config", "root/.ssh/nested/a", "root/.git/x", "root/.git/y", "root/local.keystore"];
  const files = data.map(relativePath => ({ relativePath, slice() { throw Error("excluded file was read"); } }));
  const list = await scanFiles(files);
  assert.deepEqual(list.ignored, { personal: 3, generated: 1, link: 0 });
  assert.deepEqual(list.files, []);
  assert.ok(!JSON.stringify(list).includes(".ssh"));
});

test("incremental browser digests match Node across a chunk boundary and for empty files", async () => {
  const bytes = Buffer.alloc(chunk * 2 + 17, 61);
  const trace = [];
  const result = await scanFiles([
    { file: new File([bytes], "large.bin"), relativePath: "dir/files/large.bin" },
    { file: new File([], "blank.txt"), relativePath: "dir/blank.txt" },
  ], step => trace.push(step.done));
  assert.deepEqual(result.files, [file("blank.txt", ""), file("files/large.bin", bytes)]);
  assert.deepEqual(trace, [0, chunk, chunk * 2, bytes.length, bytes.length]);
});

test("cancelling a long read stops at the next boundary", async () => {
  const control = new AbortController();
  let reads = 0;
  const bytes = new Uint8Array(chunk * 2);
  const file = { name: "large", size: bytes.length, slice(a,b) {
    reads++;
    control.abort();
    return new Blob([bytes.slice(a,b)]);
  }};
  await assert.rejects(scanFiles([file], () => {}, control.signal), { name: "AbortError" });
  assert.equal(reads, 1);
});

test("duplicate basenames, different roots and a shortened read give actionable errors", async () => {
  await assert.rejects(scanFiles([new File(["a"], "x"), new File(["b"], "x")]), /重复/);
  const items = ["before/a", "after/b"].map(relativePath => ({ relativePath, file: new File([], "a") }));
  await assert.rejects(scanFiles(items), /一份目录/);
  await assert.rejects(scanFiles([{name:"x", size:2, slice:()=>new Blob(["a"])}]), /发生变化/);
});

test("a worker can request bounded slices by index without seeing excluded file bytes", async () => {
  const request = [];
  const rows = [
    { size: 200, index: 0, relativePath: "before/.env" },
    { size: chunk + 31, index: 1, relativePath: "before/a.bin" },
    { size: 0, index: 2, relativePath: "before/b.bin" },
  ];
  const bytes = new Uint8Array(chunk + 31).fill(9);
  const result = await scanFiles(rows, undefined, undefined, async ({ index }, from, to) => {
    request.push([index, from, to]);
    return bytes.slice(from, to).buffer;
  });
  assert.deepEqual(request, [[1, 0, chunk], [1, chunk, chunk + 31]]);
  assert.deepEqual(result.files, [file("a.bin", bytes), file("b.bin", "")]);
  assert.equal(result.ignored.personal, 1);
});
