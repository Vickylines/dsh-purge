import { prepareFiles, scanPrepared } from "../src/scan.mjs";
import { compareText, readText, pageOf } from "../src/text.mjs";

// A text session uses its own worker. Return one page of context, with
// the decoded documents and the match table local to this session.
const documents = [];
let comparison;
function inspect(data) {
  if (data.type === "original") {
    const { side, entry, bytes } = data;
    try {
      documents[side] = readText(entry, bytes);
    } catch (error) {
      postMessage({ side, problem: error.message });
      return;
    }
    postMessage({ side, accepted: true });
    if (!documents[0] || !documents[1]) return;
    comparison = compareText(documents[0], documents[1]);
    postMessage({ preview: pageOf(comparison, 0, 0) });
  } else postMessage({ preview: pageOf(comparison, data.index, data.page, data.onlyText) });
}

// Only one batch is in flight. Files stay in the window, the worker asks
// for the slices it accepted and hashes buffers in manifest order.
function read(parts) {
  return new Promise(resolve => {
    self.onmessage = event => resolve(event.data);
    const request = parts.map(({ file, limit }) => ({ index: file.index, limit }));
    postMessage({ request });
  });
}

self.onmessage = async ({ data }) => {
  if (data.type === "original" || data.type === "page") return inspect(data);
  let previous = -Infinity;
  function progress(state) {
    const now = performance.now();
    if (now - previous < 85 && state.completed !== state.total) return;
    previous = now;
    postMessage({ progress: state });
  }
  try {
    const queue = prepareFiles(data);
    const list = await scanPrepared(queue, progress, undefined, read);
    // The final list is sorted and may omit entire directories. Use the
    // accepted paths from the scan to connect each record to its source.
    const positions = new Map();
    for (const { path, file } of queue.jobs) positions.set(path, file.index);
    const indices = Uint32Array.from(list.files, item => positions.get(item.path));
    postMessage({ list, indices }, [indices.buffer]);
  } catch (error) {
    postMessage({ error: error.message });
  }
};
