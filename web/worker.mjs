import { scanBatches } from "../src/scan.mjs";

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
  let previous = -Infinity;
  function progress(state) {
    const now = performance.now();
    if (now - previous < 85 && state.completed !== state.total) return;
    previous = now;
    postMessage({ progress: state });
  }
  try {
    const list = await scanBatches(data, progress, undefined, read);
    postMessage({ list });
  } catch (error) {
    postMessage({ error: error.message });
  }
};
