import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseList } from "../src/files.mjs";
import { samples, sampleFiles } from "../src/demo.mjs";
import { scanFiles } from "../src/scan.mjs";

const root = new URL("../", import.meta.url);
const read = async name => (await readFile(new URL(name, root), "utf8")).replaceAll("\r\n", "\n");
const script = async (entry, plugins, define = {}) => {
  const result = await build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: ["web/" + entry + ".mjs"], bundle: true, platform: "browser", format: "iife",
    target: "es2022", charset: "utf8", minify: true, write: false, define, plugins,
  });
  return result.outputFiles[0].text;
};
const digest = value => "'sha256-" + createHash("sha256").update(value).digest("base64") + "'";

export async function buildPage(input, plugins = [], { template = read, precompute = true } = {}) {
  const supplied = input === undefined ? null : parseList(input);
  const [worker, html, css, license] = await Promise.all([
    script("worker", plugins), template("web/index.html"), template("web/style.css"), read("node_modules/@noble/hashes/LICENSE"),
  ]);
  const values = { WORKER_CODE: JSON.stringify(worker), SUPPLIED_LIST: JSON.stringify(supplied) };
  if (precompute) {
    const examples = {};
    for (const key of Object.keys(samples)) examples[key] = await scanFiles(sampleFiles(key));
    values.SAMPLE_LISTS = JSON.stringify(examples);
  }
  const js = await script("app", plugins, values);
  const policy = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
    "style-src " + digest(css), "script-src " + digest(js), "worker-src blob:",
  ].join("; ");
  const parts = {
    POLICY: policy, CSS: css, SCRIPT: js,
    LICENSE: license.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
  };
  const page = html.replace(/\{\{([A-Z]+)\}\}/g, (_, name) => parts[name]);
  return page;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--with-list")) {
    throw new Error("node tools/build.mjs [--with-list <before.json>]");
  }
  const supplied = args.length ? JSON.parse((await readFile(args[1], "utf8")).replace(/^\ufeff/, "")) : undefined;
  const destination = supplied ? "dist/receipt.html" : "dist/handoff.html";
  const page = await buildPage(supplied);
  await mkdir(new URL("dist/", root), { recursive: true });
  await writeFile(new URL(destination, root), page, "utf8");
  console.log(destination, Buffer.byteLength(page), "bytes");
  if (supplied) console.log("随附清单包含 " + supplied.files.length + " 条相对路径、字节数和 SHA-256。");
}
