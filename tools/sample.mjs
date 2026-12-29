import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { samples } from "../src/demo.mjs";

const root = process.argv[2] ?? ".preview";
for (const [side, items] of Object.entries(samples)) {
  for (const [name, bytes] of Object.entries(items)) {
    const file = join(root, side, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes, { flag: "wx" });
  }
}
console.log("示例已生成。");
