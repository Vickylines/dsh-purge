import { textLimit } from "../src/versions.mjs";

// File objects remain tied to the in-memory list entries, never to the
// progress format. A restored entry can be linked again after verification.
const sources = new WeakMap();

export function remember(list, indices, files) {
  list.files.forEach((entry, i) => {
    if (entry.bytes <= textLimit) sources.set(entry, files[indices[i]]);
  });
}

export function original(entry) {
  return sources.get(entry);
}

export function linkOriginal(entry, file) {
  sources.set(entry, file);
}
