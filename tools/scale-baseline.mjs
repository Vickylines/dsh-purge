import { execFileSync } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPage } from "./build.mjs";

// Recreate the two pages from the 1.1 folder study. Both use the same
// interface and fixtures. Only the three scanner modules differ.
const root = fileURLToPath(new URL("../", import.meta.url));
const base = "039b2630ff5ad7d55e4f3de11b62795614abec8a";
const study = "40b11138f1905fa4d658d4867d2c2aacaf17b59d";
const read = (path, ref = study) => execFileSync("git", ["show", ref + ":" + path], { cwd: root, encoding: "utf8" });
const sources = new Set(["src/scan.mjs", "web/scan.mjs", "web/worker.mjs"]);
function revision(ref) {
  return {
    name: "folder-study",
    setup(build) {
      build.onLoad({ filter: /\.mjs$/ }, args => {
        const path = relative(root, args.path).split(sep).join("/");
        if (!/^(src|web)\//.test(path)) return;
        return { contents: read(path, sources.has(path) ? ref : study), loader: "js" };
      });
    },
  };
}
const output = resolve(process.argv[2] ?? ".preview/reader-comparison");
await mkdir(output, { recursive: true });
for (const [filename, ref] of [["serial.html", base], ["streams.html", study]]) {
  const html = await buildPage(undefined, [revision(ref)], { template: read, precompute: false });
  await writeFile(resolve(output, filename), html);
  console.log(filename, Buffer.byteLength(html));
}
const previous = resolve(output, "previous");
await mkdir(previous, { recursive: true });
for (const name of ["node.mjs", "files.mjs"]) await writeFile(resolve(previous, name), read("src/" + name, base));

const reference = resolve(output, "v1.1");
await mkdir(reference, { recursive: true });
for (const name of ["files.mjs", "round.mjs", "round-report.mjs"]) {
  await writeFile(resolve(reference, name), read("src/" + name));
}
