import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { compare, saveReview } from "../src/files.mjs";
import { lists, redelivery } from "./scale.mjs";
import { scanFolder } from "../src/node.mjs";

const base = resolve(process.argv[2] ?? ".preview/redelivery-test");
const target = join(base, "received");
const { left, right } = lists();
const comparison = compare(left, right);
const reviewed = new Set(comparison.rows.slice(0, comparison.changes).map(row => row.number));
const next = redelivery(right);

function contents(path) {
  const [folder, label] = path.split("/");
  const n = parseInt(label, 10);
  if (folder === "共同") return n < 500 ? "x" + label.slice(1) : label;
  if (folder === "正文") return (n < 4500 ? "a" : n < 5000 ? "c" : "b") + label;
  if (folder === "新目录") return label;
  return "统一图注";
}

await mkdir(base, { recursive: true });
await mkdir(target);
for (const dir of new Set(next.files.map(file => dirname(file.path)))) await mkdir(join(target, dir));
const queue = next.files.values();
async function materialize() {
  for (const file of queue) {
    const data = contents(file.path);
    assert.equal(createHash("sha256").update(data).digest("hex"), file.sha256);
    await writeFile(join(target, file.path), data, { flag: "wx" });
  }
}
await Promise.all(Array.from({ length: 8 }, materialize));
await writeFile(join(base, "progress.json"), JSON.stringify(saveReview(left, right, comparison, reviewed)), { flag: "wx" });
await writeFile(join(base, "list.json"), JSON.stringify(next), { flag: "wx" });
const t = performance.now();
assert.deepEqual(await scanFolder(target), next);
console.log("Node scan, ms", Math.round(performance.now() - t), "files", next.files.length, "folder", target);
