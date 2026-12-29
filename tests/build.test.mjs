import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeList } from "../src/files.mjs";
import { buildPage } from "../tools/build.mjs";

function verify(page) {
  const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.ok(policy.includes("connect-src 'none'"));
  assert.ok(policy.includes("worker-src blob:"));
  for (const kind of ["script", "style"]) {
    const content = page.split("<" + kind + ">")[1].split("</" + kind + ">")[0];
    const hash = createHash("sha256").update(content).digest("base64");
    assert.ok(policy.includes(kind + "-src 'sha256-" + hash + "'"));
  }
  assert.equal(page.split("</script>").length, 2);
  assert.doesNotMatch(page, /<(?:script|img|link)\s+(?:src|href)=/i);
  assert.match(page, /@noble\/hashes/);
}

test("the standard page is deterministic, offline and independent of any list", async () => {
  const page = await buildPage();
  assert.equal(await buildPage(), page);
  verify(page);
});

test("a bundled inventory only includes canonical fields and treats names as data", async () => {
  const list = makeList([{
    path: "folder/</script>{{LICENSE}}.txt",
    bytes: 4, sha256: createHash("sha256").update("test").digest("hex"),
  }]);
  list.notes = "local-note-not-for-export";
  list.files[0].absolutePath = "private-folder-not-for-export";
  const page = await buildPage(list);
  verify(page);
  assert.match(page, /\{\{LICENSE\}\}\.txt/);
  assert.doesNotMatch(page, /local-note-not-for-export|private-folder-not-for-export/);
  await assert.rejects(buildPage(null), /文件清单/);
  await assert.rejects(buildPage({ ...list, files: [{ ...list.files[0], path: "../bad" }] }), /相对路径/);
});
