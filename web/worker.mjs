import { scanFiles } from "../src/scan.mjs";

// scanFiles asks for its next slice only after consuming the previous one.
// The owning window transfers the buffer, including on a local file: page.
function read(file, offset, end) {
  return new Promise(resolve => {
    self.onmessage = event => resolve(event.data);
    postMessage({ request: { index: file.index, offset, end } });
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
    const list = await scanFiles(data, progress, undefined, read);
    postMessage({ list });
  } catch (error) {
    postMessage({ error: error.message });
  }
};
