// Fixture for tools/scale-browser.mjs. Each group of 32 starts with one
// large file and contains several medium files and short notes.
import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { scanFolder } from "../src/node.mjs";
import { makeList, compare, saveReview } from "../src/files.mjs";
import { createHash } from "node:crypto";
const base = resolve(process.argv[2] ?? ".preview/mixed");
const directory = join(base, "received");
await mkdir(base, { recursive: true });
await mkdir(directory);
const items = [];
for (let n = 0; n < 768; n++) {
  const length = n % 32 === 0 ? 1200000 + n : n % 6 === 0 ? 32000 + n : n % 3 === 0 ? 512 : 37;
  const data = Buffer.alloc(length, n % 255);
  data.writeUInt32LE(n);
  const path = String(n).padStart(3, "0") + ".dat";
  await writeFile(join(directory, path), data, { flag: "wx" });
  const before = Buffer.from("earlier-" + n);
  items.push({ path, bytes: before.length, sha256: createHash("sha256").update(before).digest("hex") });
}
const left = await scanFolder(directory);
const right = makeList(items);
const previous = compare(left, right);
const progress = saveReview(left, right, previous, new Set([1, 2, 3]));
await writeFile(join(base, "progress.json"), JSON.stringify(progress), { flag: "wx" });
await writeFile(join(base, "list.json"), JSON.stringify(left), { flag: "wx" });
console.log("Mixed folder", left.files.length, "files", previous.before.bytes, "bytes");
