import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { scanFolder } from "../src/node.mjs";

const [folder = ".preview/redelivery-test", reference = ".preview/reader-comparison", runs = "6"] = process.argv.slice(2);
const source = resolve(folder, "received");
const previous = await import(pathToFileURL(resolve(reference, "previous/node.mjs")).href);
const expected = JSON.parse(await readFile(resolve(folder, "list.json"), "utf8"));
const results = [];
const versions = [["serial", previous.scanFolder], ["concurrent", scanFolder]];
for (let run = 1; run <= Number(runs); run++) {
  for (const [version, measure] of run % 2 ? versions : [...versions].reverse()) {
    const start = performance.now();
    const result = await measure(source);
    const elapsed = +(performance.now() - start).toFixed(1);
    assert.deepEqual(result, expected);
    results.push({ run, version, elapsed });
  }
}
console.log(JSON.stringify({
  node: process.version, os: process.platform, files: expected.files.length,
  bytes: expected.files.reduce((sum, f) => sum + f.bytes, 0), results,
}, null, 2));
