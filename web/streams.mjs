// Fill up to the worker's requested byte budget. BYOB returns ownership
// of the buffer through value, including on the final, short read.
export function openFiles(files, signal) {
  const readers = new Map();
  async function read({ index, limit }) {
    let reader = readers.get(index);
    if (!reader) {
      reader = files[index].stream().getReader({ mode: "byob" });
      readers.set(index, reader);
    }
    let block = new Uint8Array(limit);
    let count = 0;
    while (count < limit) {
      const { done, value } = await reader.read(block.subarray(count));
      signal.throwIfAborted();
      block = new Uint8Array(value.buffer);
      count += value.byteLength;
      if (done) {
        readers.delete(index);
        reader.releaseLock();
        return { data: block.subarray(0, count), done: true };
      }
    }
    return { data: block, done: false };
  }
  return {
    read: requests => Promise.all(requests.map(read)),
    close: () => Promise.allSettled(Array.from(readers.values(), reader => reader.cancel())),
  };
}
