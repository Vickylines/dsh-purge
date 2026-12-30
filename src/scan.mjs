import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { makeList, pathOf, selection } from "./files.mjs";

export const chunk = 2 * 1024 * 1024;
export const initialSlices = 64;
export const maxSlices = 256;
export const firstBlock = 2048;

const readSlice = (file, offset, end) => file.slice(offset, end).arrayBuffer();

// A direct reader has an exact length and can seek to a specific slice.
export function scanFiles(input, progress, signal, read = readSlice) {
  return scanBatches(input, progress, signal, async ([{ file, offset, limit }]) => {
    const end = Math.min(offset + limit, file.size);
    const data = end === offset ? new Uint8Array() : new Uint8Array(await read(file, offset, end));
    if (data.byteLength !== end - offset) throw new Error("读取时文件发生变化，请重新选择文件夹。");
    return [{ data, done: end === file.size }];
  }, 1);
}

// The browser sends paths up front. Size becomes known at the end of a
// stream, so the main thread never needs a synchronous stat for each file.
export function prepareFiles(input) {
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
    if (file.size === undefined) bytes = undefined;
    else if (bytes !== undefined) bytes += file.size;
  }
  return { jobs, ignored, bytes };
}

export async function scanBatches(input, progress, signal, read, width = maxSlices) {
  return scanPrepared(prepareFiles(input), progress, signal, read, width);
}

export async function scanPrepared({ jobs, ignored, bytes }, progress = () => {}, signal, read, width = maxSlices) {
  let done = 0;
  const entries = [];
  const update = () => progress({ done, bytes, completed: entries.length, total: jobs.length });
  update();
  // A short first block avoids reserving most of the 2 MiB budget for
  // small notes. If a whole batch finishes in one read, widen the next.
  // Otherwise fill free slots while unfinished streams share the balance.
  const mixed = Math.min(width, initialSlices);
  const probe = width > 1 && jobs.length > mixed;
  let active = [], cursor = 0, target = mixed;
  while (cursor < jobs.length || active.length) {
    signal?.throwIfAborted();
    const continuing = active.length;
    while (cursor < jobs.length && active.length < target) {
      active.push({ ...jobs[cursor++], hash: sha256.create(), offset: 0 });
    }
    const first = probe ? firstBlock : Math.floor(chunk / active.length);
    const remaining = chunk - first * (active.length - continuing);
    const share = continuing ? Math.floor(remaining / continuing) : 0;
    const requests = active.map(({ file, offset }, i) =>
      ({ file, offset, limit: i < continuing ? share : first }));
    const buffers = await read(requests);
    signal?.throwIfAborted();
    const next = [];
    for (const [index, job] of active.entries()) {
      const block = buffers[index];
      job.hash.update(block.data);
      job.offset += block.data.byteLength;
      done += block.data.byteLength;
      if (!block.done) {
        next.push(job);
        continue;
      }
      if (job.file.size !== undefined && job.offset !== job.file.size) {
        throw new Error("读取时文件发生变化，请重新选择文件夹。");
      }
      entries.push({ path: job.path, bytes: job.offset, sha256: bytesToHex(job.hash.digest()) });
    }
    update();
    target = !continuing && !next.length ? width : mixed;
    active = next;
  }
  return makeList(entries, ignored);
}
