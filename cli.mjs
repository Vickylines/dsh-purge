import { readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { compare, parseList, reportCsv } from "./src/files.mjs";
import { openProgress, recheck, saveProgress } from "./src/round.mjs";
import { reviewSummary, roundCsv } from "./src/round-report.mjs";
import { scanFolder } from "./src/node.mjs";

const help = [
  "node cli.mjs scan <folder> <list.json>",
  "node cli.mjs compare <before.json> <after.json> [--strict] [--progress <review.json>] [--csv <output.csv>] [--paths]",
  "node cli.mjs recheck <progress.json> <redelivery.json> <next.json> [--strict]",
  "node cli.mjs review <progress.json> [--strict] [--csv <output.csv> [--round] [--paths]]",
].join("\n");

async function read(source) {
  const text = await readFile(source, "utf8");
  return JSON.parse(text.replace(/^\ufeff/, ""));
}

const save = (file, data) => writeFile(file, data, { encoding: "utf8", flag: "wx" });

async function main(args) {
  const [command, ...inputs] = args;
  if (!command || command === "--help") return console.log(help);
  if (command === "scan" && inputs.length === 2) {
    const [folder, file] = inputs;
    const parent = await realpath(dirname(resolve(file)));
    const relation = relative(await realpath(folder), parent);
    if (!isAbsolute(relation) && relation !== ".." && !relation.startsWith(".." + sep)) {
      throw new Error("请把清单保存在交付目录之外，避免下次把清单本身算入。");
    }
    const list = await scanFolder(folder);
    await save(file, JSON.stringify(list, null, 2) + "\n");
    return console.log("已写入 " + list.files.length + " 份文件的记录。");
  }
  let result, progressPath;
  if (command === "compare" && inputs.length >= 2) {
    const before = parseList(await read(inputs.shift()));
    const after = parseList(await read(inputs.shift()));
    result = { left: before, right: after, comparison: compare(before, after), reviewed: new Set() };
  } else if (command === "recheck" && (inputs.length === 3 || (inputs.length === 4 && inputs[3] === "--strict"))) {
    const [progress, next, destination] = inputs.splice(0, 3);
    if (destination.startsWith("--")) throw new Error(help);
    result = recheck(openProgress(await read(progress)), parseList(await read(next)));
    progressPath = destination;
  } else if (command === "review" && inputs.length) {
    result = openProgress(await read(inputs.shift()));
  } else throw new Error(help);
  let csv, strict = false, paths = false, round = false;
  while (inputs.length) {
    const flag = inputs.shift();
    if (flag === "--strict") strict = true;
    else if (flag === "--paths") paths = true;
    else if (flag === "--round") round = true;
    else if (flag === "--csv" && inputs.length && !inputs[0].startsWith("--")) csv = inputs.shift();
    else if (flag === "--progress" && command === "compare" && inputs.length && !inputs[0].startsWith("--")) {
      progressPath = inputs.shift();
    }
    else throw new Error(help);
  }
  if (paths && !csv) throw new Error("--paths 需要搭配 --csv 及保存位置。");
  if (round && !(csv && result.round)) throw new Error("--round 需要搭配补发进度文件与 --csv。");
  if (progressPath) await save(progressPath, JSON.stringify(saveProgress(result), null, 2) + "\n");
  if (csv) await save(csv, round ? roundCsv(result, paths) : reportCsv(result.comparison, result.reviewed, paths));
  console.log(reviewSummary(result));
  if (strict && result.comparison.changes) process.exitCode = 1;
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  const reasons = {
    EEXIST: "输出文件已存在，请换一个名称。",
    EACCES: "当前账户无权读写指定位置。",
    ENOENT: "请检查输入文件和输出目录的位置。",
    EPERM: "请检查当前目录的访问权限。",
  };
  const message = error instanceof SyntaxError ? "请选择完整的 JSON 文件。"
    : error.code ? reasons[error.code] || "文件操作出错，代码 " + error.code : error.message;
  console.error(message);
  process.exitCode = 2;
}
