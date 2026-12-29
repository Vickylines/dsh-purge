import { createHash } from "node:crypto";
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import { makeList, pathOf, selection } from "./files.mjs";

async function digest(file, buffer) {
  const stream = await open(file, "r");
  try {
    const before = await stream.stat({ bigint: true });
    const hash = createHash("sha256");
    let bytes = 0;
    const length = Number(before.size);
    while (bytes < length) {
      const { bytesRead } = await stream.read(buffer, 0, Math.min(buffer.length, length - bytes));
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      bytes += bytesRead;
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
  const pending = [];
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
        pending.push({ path: relative, file });
      } else {
        ignored.link++;
      }
    }
  }
  await visit(root, "");
  // Share a single queue. Each reader has one open file and one buffer.
  const queue = pending.values();
  const files = [];
  let failure;
  async function consume() {
    const buffer = Buffer.allocUnsafe(256 * 1024);
    for (const { path, file } of queue) {
      if (failure) break;
      try {
        files.push({ path, ...await digest(file, buffer) });
      } catch (error) {
        failure ??= error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, pending.length) }, consume));
  if (failure) throw failure;
  return makeList(files, ignored);
}
