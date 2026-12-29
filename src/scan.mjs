import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { makeList, pathOf, selection } from "./files.mjs";

export const chunk = 2 * 1024 * 1024;

const readSlice = (file, offset, end) => file.slice(offset, end).arrayBuffer();

// Request one slice at a time. A caller can supply a reader for files that
// live in another execution context, without copying an entire file.
export async function scanFiles(input, progress = () => {}, signal, read = readSlice) {
  const { ignored, accept } = selection();
  const jobs = [];
  let folder;
  let bytes = 0;
  for (const item of input) {
    const file = item.file ?? item;
    const original = item.relativePath || file.webkitRelativePath || file.name;
    const slash = original.indexOf("/");
    const root = slash < 0 ? "" : original.slice(0, slash);
    if (slash === 0 || (folder !== undefined && root !== folder)) {
      throw new Error("一次请选择一份目录，或一组同级文件。");
    }
    folder = root;
    const path = pathOf(original.slice(slash + 1));
    if (!accept(path)) continue;
    jobs.push({ file, path });
    bytes += file.size;
  }
  let done = 0;
  const entries = [];
  const update = () => progress({ done, bytes, completed: entries.length, total: jobs.length });
  update();
  for (const { file, path } of jobs) {
    signal?.throwIfAborted();
    const hash = sha256.create();
    for (let offset = 0; offset < file.size; offset += chunk) {
      const end = Math.min(offset + chunk, file.size);
      const data = new Uint8Array(await read(file, offset, end));
      signal?.throwIfAborted();
      if (data.byteLength !== end - offset) throw new Error("读取时文件发生变化，请重新选择文件夹。");
      hash.update(data);
      done += data.byteLength;
      if (end < file.size) update();
    }
    entries.push({ path, bytes: file.size, sha256: bytesToHex(hash.digest()) });
    update();
  }
  return makeList(entries, ignored);
}
