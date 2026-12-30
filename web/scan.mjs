import { samples } from "../src/demo.mjs";
import { openFiles } from "./streams.mjs";
import { remember, linkOriginal } from "./originals.mjs";

// One immutable script URL lives as long as this document. Cancelling a
// scan terminates its worker without revoking a URL still loading in WebKit.
const workerUrl = URL.createObjectURL(new Blob([WORKER_CODE], { type: "text/javascript" }));

export function openWorker() {
  return new Worker(workerUrl);
}

// The bundled examples have already been scanned at build time. Keep
// their bytes available for the same on-demand checks as local files.
export function sampleList(key) {
  const list = SAMPLE_LISTS[key];
  for (const item of list.files) linkOriginal(item, new Blob([samples[key][item.path]]));
  return list;
}

// WebKit can open local files on the page even when its worker cannot.
export function readFiles(files, update, signal) {
  const rows = files.map((file, index) => ({
    index, relativePath: file.relativePath || file.webkitRelativePath || file.name,
  }));
  const source = openFiles(files, signal);
  const worker = openWorker();
  let cancel;
  return new Promise((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = async event => {
      const message = event.data;
      if (message.request) {
        try {
          const blocks = await source.read(message.request);
          if (!signal.aborted) worker.postMessage(blocks, blocks.map(block => block.data.buffer));
        } catch {
          reject(new Error("读取文件时中断，请检查文件是否已移动或正在写入。"));
        }
      } else if (message.progress) update(message.progress);
      else if (message.list) {
        remember(message.list, message.indices, files);
        resolve(message.list);
      } else reject(new Error(message.error));
    };
    worker.onerror = event => reject(new Error(event.message || "文件读取中断。请重新选择文件夹。"));
    worker.postMessage(rows);
  }).finally(() => {
    signal.removeEventListener("abort", cancel);
    worker.terminate();
    return source.close();
  });
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type + ";charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function jsonFile(file) {
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error("请选择完整的 UTF-8 JSON 文件。");
  }
}
