import { createHash } from "node:crypto";
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import { makeList, pathOf, selection } from "./files.mjs";

async function digest(file) {
  const stream = await open(file, "r");
  try {
    const before = await stream.stat({ bigint: true });
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const block of stream.createReadStream({ autoClose: false, highWaterMark: 1024 * 1024 })) {
      hash.update(block);
      bytes += block.length;
    }
    const after = await stream.stat({ bigint: true });
    if (before.size !== BigInt(bytes) || after.size !== before.size || before.mtimeNs !== after.mtimeNs) {
      throw new Error("读取时文件发生变化，请在写入结束后重新生成。");
    }
    return { bytes, sha256: hash.digest("hex") };
  } finally {
    await stream.close();
  }
}

export async function scanFolder(root) {
  const { ignored, accept, include } = selection();
  const files = [];
  if (!(await lstat(root)).isDirectory()) throw new Error("请选择实际文件夹。");
  async function visit(directory, prefix) {
    for await (const entry of await opendir(directory)) {
      const relative = pathOf(prefix + entry.name);
      if (!include(relative)) continue;
      const file = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(file, relative + "/");
      } else if (entry.isFile()) {
        accept(relative);
        files.push({ path: relative, ...await digest(file) });
      } else {
        ignored.link++;
      }
    }
  }
  await visit(root, "");
  return makeList(files, ignored);
}
