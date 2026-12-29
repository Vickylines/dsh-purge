import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { samples } from "../src/demo.mjs";

export async function fixture() {
  const base = tmpdir();
  const root = await mkdtemp(join(base, "handoff-test-"));
  const path = (...parts) => join(root, ...parts);
  const put = async (name, data) => {
    const file = path(name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data, { flag: "wx" });
    return file;
  };
  const close = async () => {
    if (dirname(root) !== base || !root.startsWith(join(base, "handoff-test-"))) throw new Error(root);
    await rm(root, { recursive: true, force: false, maxRetries: 3 });
  };
  try {
    for (const [folder, entries] of Object.entries(samples)) {
      for (const [name, text] of Object.entries(entries)) await put(join(folder, name), text);
    }
    return { path, put, close };
  } catch (error) {
    await close();
    throw error;
  }
}
