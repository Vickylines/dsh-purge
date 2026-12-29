import { sampleFiles } from "../src/demo.mjs";

// One immutable script URL lives as long as this document. Cancelling a
// scan terminates its worker without revoking a URL still loading in WebKit.
const workerUrl = URL.createObjectURL(new Blob([WORKER_CODE], { type: "text/javascript" }));

// WebKit can read a local file in the page even when its worker cannot.
// Send metadata first, then transfer one requested slice per message.
export function readFiles(input, example, update, signal) {
  const files = example ? sampleFiles(example) : input;
  const worker = new Worker(workerUrl);
  const rows = files.map((file, index) => ({
    index, size: file.size, relativePath: file.relativePath || file.webkitRelativePath || file.name,
  }));
  let cancel;
  return new Promise((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = async event => {
      const message = event.data;
      if (message.request) {
        const { index, offset, end } = message.request;
        try {
          const block = await files[index].slice(offset, end).arrayBuffer();
          if (!signal.aborted) worker.postMessage(block, [block]);
        } catch {
          reject(new Error("读取文件时中断，请检查文件是否已移动或正在写入。"));
        }
      } else if (message.progress) update(message.progress);
      else if (message.list) resolve(message.list);
      else reject(new Error(message.error));
    };
    worker.onerror = event => reject(new Error(event.message || "文件读取中断。请重新选择文件夹。"));
    worker.postMessage(rows);
  }).finally(() => {
    signal.removeEventListener("abort", cancel);
    worker.terminate();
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
