import { execFileSync } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPage } from "./build.mjs";

// Keep the application, test data and build tools fixed. Substitute only
// the three original scanner modules from this branch's first revision.
const root = fileURLToPath(new URL("../", import.meta.url));
const base = "039b2630ff5ad7d55e4f3de11b62795614abec8a";
const prior = path => execFileSync("git", ["show", base + ":" + path], { cwd: root, encoding: "utf8" });
const legacy = {
  name: "previous-reader",
  setup(build) {
    build.onLoad({ filter: /(?:scan|worker)\.mjs$/ }, args => {
      const path = relative(root, args.path).split(sep).join("/");
      if (!["src/scan.mjs", "web/scan.mjs", "web/worker.mjs"].includes(path)) return;
      return { contents: prior(path), loader: "js" };
    });
  },
};
const output = resolve(process.argv[2] ?? ".preview/reader-comparison");
await mkdir(output, { recursive: true });
for (const [filename, plugins] of [["serial.html", [legacy]], ["streams.html", []]]) {
  const html = await buildPage(undefined, plugins);
  await writeFile(resolve(output, filename), html);
  console.log(filename, Buffer.byteLength(html));
}
const previous = resolve(output, "previous");
await mkdir(previous, { recursive: true });
for (const name of ["node.mjs", "files.mjs"]) await writeFile(resolve(previous, name), prior("src/" + name));
