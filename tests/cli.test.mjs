import assert from "node:assert/strict";
import test from "node:test";
import { readFile, symlink, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sampleFiles } from "../src/demo.mjs";
import { compare, parseList, reportCsv, saveReview, summaryText } from "../src/files.mjs";
import { scanFolder } from "../src/node.mjs";
import { scanFiles } from "../src/scan.mjs";
import { fixture } from "./fixture.mjs";
import { openProgress, recheck } from "../src/round.mjs";
import { reviewSummary, roundCsv } from "../src/round-report.mjs";

const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url));
const read = file => readFile(file, "utf8");
const before = await scanFiles(sampleFiles("before"));
const after = await scanFiles(sampleFiles("after"));
const comparison = compare(before, after);

async function scenario(t) {
  const env = await fixture();
  t.after(env.close);
  const run = (expected, ...args) => {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [cli, ...args], {
      encoding: "utf8", windowsHide: true, cwd: env.path(),
    });
    assert.ifError(error);
    assert.equal(status, expected, args + "\n" + stderr + stdout);
    assert.equal(expected === 2 ? stdout : stderr, "");
    return (expected === 2 ? stderr : stdout).replaceAll("\r\n", "\n").trim();
  };
  return { ...env, run };
}

test("Node and browser produce identical inventories for nested folders", async t => {
  const { run, path } = await scenario(t);
  run(0, "scan", "before", "first list.json");
  assert.deepEqual(parseList(JSON.parse(await read(path("first list.json")))), before);
  assert.deepEqual(await scanFolder(path("after")), after);
  run(0, "compare", "first list.json", "first list.json", "--strict");
});

test("report contains aggregate data unless paths are explicitly requested", async t => {
  const { run, put, path } = await scenario(t);
  await put("a.json", "\ufeff" + JSON.stringify(before));
  await put("b.json", JSON.stringify(after));
  const args = ["compare", "a.json", "b.json"];
  assert.equal(run(0, ...args, "--csv", "summary.csv"), summaryText(comparison));
  assert.equal(await read(path("summary.csv")), reportCsv(comparison));
  assert.equal(run(1, ...args, "--strict", "--paths", "--csv", "files.csv"), summaryText(comparison));
  assert.equal(await read(path("files.csv")), reportCsv(comparison, new Set(), true));
});

test("review an in-progress browser export without changing the original", async t => {
  const { run, path, put } = await scenario(t);
  const done = new Set([1, 3, 6]);
  const progress = JSON.stringify(saveReview(before, after, comparison, done));
  await put("round.json", progress);
  const output = run(1, "review", "round.json", "--csv", "round.csv", "--strict");
  assert.equal(output, summaryText(comparison, done));
  assert.equal(await read(path("round.csv")), reportCsv(comparison, done));
  assert.equal(await read(path("round.json")), progress);
});

test("produce an initial browser-compatible review from the command line", async t => {
  const { run, put, path } = await scenario(t);
  await put("before.json", JSON.stringify(before));
  await put("after.json", JSON.stringify(after));
  const args = ["compare", "before.json", "after.json", "--progress"];
  assert.equal(run(1, ...args, "first.json", "--strict"), summaryText(comparison));
  assert.deepEqual(openProgress(JSON.parse(await read(path("first.json")))), {
    left: before, right: after, comparison, reviewed: new Set(),
  });
  assert.match(run(2, ...args, "first.json"), /已存在/);
  assert.match(run(2, ...args, "--paths"), /node cli/);
});

test("recheck an on-disk progress file, restore both rounds, and export a redacted or detailed timeline", async t => {
  const { run, path, put } = await scenario(t);
  const progress = saveReview(before, after, comparison, new Set([1, 3, 6]));
  await put("round.json", JSON.stringify(progress));
  const next = recheck(openProgress(progress), await scanFolder(path("redelivery")));
  run(0, "scan", "redelivery", "again.json");
  const args = ["recheck", "round.json", "again.json", "next.json"];
  assert.equal(run(1, ...args, "--strict"), reviewSummary(next));
  assert.deepEqual(openProgress(JSON.parse(await read(path("next.json")))), next);
  assert.match(run(2, ...args), /已存在/);
  assert.match(run(2, "review", "round.json", "--round", "--csv", "no.csv"), /补发进度文件/);
  assert.match(run(2, "review", "next.json", "--round"), /--csv/);
  assert.match(run(2, "recheck", "round.json", "again.json", "--strict"), /node cli/);
  assert.equal(run(0, "review", "next.json", "--round", "--csv", "changes.csv"), reviewSummary(next));
  assert.equal(await read(path("changes.csv")), roundCsv(next));
  run(0, "review", "next.json", "--round", "--paths", "--csv", "named.csv");
  assert.equal(await read(path("named.csv")), roundCsv(next, true));
  run(0, "scan", "before", "fixed.json");
  run(0, "recheck", "next.json", "fixed.json", "last.json", "--strict");
  assert.equal(openProgress(JSON.parse(await read(path("last.json")))).comparison.changes, 0);
});

test("keep lists out of the tree, keep existing files and reject unknown switches", async t => {
  const { run, put, path } = await scenario(t);
  assert.match(run(2, "scan", "after", "after/list.json"), /目录之外/);
  assert.match(run(2, "scan", "after", "after/资料/list.json"), /目录之外/);
  await put("existing.json", "existing");
  assert.match(run(2, "scan", "after", "existing.json"), /已存在/);
  assert.equal(await read(path("existing.json")), "existing");
  await put("bad.json", "{");
  assert.match(run(2, "review", "bad.json"), /完整的 JSON/);
  await put("input.json", JSON.stringify(before));
  assert.match(run(2, "compare", "input.json", "input.json", "--paths"), /需要搭配/);
  assert.match(run(2, "compare", "input.json", "input.json", "--csv", "--paths"), /--help|node cli/);
  assert.match(run(2, "compare", "input.json", "input.json", "--other"), /node cli/);
  assert.match(run(0, "--help"), /--strict/);
});

test("filter subtrees before reading and skip links to adjacent folders", async t => {
  const { path, put } = await scenario(t);
  await put("before/.git/objects/a", "scratch");
  await put("before/.git/objects/b", "scratch");
  await put("before/资料/.env.local", "scratch");
  await put("before/资料/.idea/info", "scratch");
  const link = path("before", "shortcut");
  await symlink(path("after"), link, process.platform === "win32" ? "junction" : "dir");
  try {
    const actual = await scanFolder(path("before"));
    assert.deepEqual(actual.files, before.files);
    assert.deepEqual(actual.ignored, { generated: 2, personal: 1, link: 1 });
    await assert.rejects(scanFolder(link), /实际文件夹/);
  } finally {
    await unlink(link);
  }
});
