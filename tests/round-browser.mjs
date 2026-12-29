import assert from "node:assert/strict";
import { scanFolder } from "../src/node.mjs";
import { reportCsv } from "../src/files.mjs";
import { openProgress, recheck } from "../src/round.mjs";
import { roundCsv, reviewSummary } from "../src/round-report.mjs";

export async function roundBrowser({ page, work, progress, broken, reset, download, wait }) {
  const at = selector => page.locator(selector);
  const click = selector => at(selector).click();
  const rows = () => at("#rows .record").count();
  const filter = label => at("#filters button").filter({ hasText: label }).click();
  const data = async () => openProgress(JSON.parse(await download("#save")));
  const pick = async (kind, file) => {
    await click("#recheck");
    await at("#again-dialog").waitFor({ state: "visible" });
    await at("#next-" + kind).setInputFiles(file);
    await at("#again-dialog").waitFor({ state: "hidden" });
    await at("#loading").waitFor({ state: "hidden" });
  };

  await at("#review-file").setInputFiles(progress);
  await wait("#subtitle", "2 / 9");
  const initial = await data();
  const incoming = await scanFolder(work.path("redelivery"));
  const expected = recheck(initial, incoming);

  await click("#demo");
  await wait("#demo", "退出示例");
  await click("#review-1");
  await click("#review-3");
  await click("#recheck");
  await wait("#summary", "6 处差异");
  assert.deepEqual(await data(), expected);
  await click("#demo");
  assert.deepEqual(await data(), initial);

  for (const how of ["pointer", "keyboard"]) {
    if (how === "keyboard") await at("#recheck").press("Enter");
    else await click("#recheck");
    await at("#again-dialog").waitFor();
    await page.keyboard.press("Escape");
    await at("#again-dialog").waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement.id), "recheck");
  }
  await pick("list", broken);
  await wait("#error", "JSON");
  assert.deepEqual(await data(), initial);
  await pick("folder", work.path("redelivery"));
  assert.deepEqual(await data(), expected);
  await wait("#subtitle", "1 / 6");
  assert.equal(await rows(), 10);
  assert.equal(await at("#rows input").count(), 6);
  assert.equal(await at("#rows input:checked").count(), 1);
  assert.equal(await at("#timeline").getAttribute("aria-pressed"), "true");
  await at("#row-2").press("Enter");
  assert.match(await at("#detail-2 .why").textContent(), /大小相同，摘要不同/);
  assert.deepEqual(await at("#detail-2 .hash").allTextContents(), [
    initial.comparison.rows[1].before.sha256, initial.comparison.rows[1].after.sha256,
    expected.comparison.rows[1].after.sha256,
  ]);
  await at("#query").fill(initial.comparison.rows[1].after.sha256);
  assert.equal(await rows(), 1);
  await click("#current");
  assert.equal(await rows(), 0);
  await at("#query").clear();
  assert.equal(await rows(), 6);
  await click("#timeline");
  await filter("不再单列");
  assert.equal(await rows(), 4);
  assert.equal(await at("#rows input").count(), 0);
  assert.ok(await at("#pending").isHidden());
  await at(".ended .record-toggle").filter({ hasText: "图注/说明.txt" }).click();
  assert.match(await at(".ended .detail").textContent(), /归入路径变化/);
  assert.match(await at(".ended .detail").textContent(), /草稿\/南湾图注/);
  await filter("保持原样");
  assert.equal(await rows(), 3);
  await click("#review-3");
  expected.reviewed.delete(3);
  await filter("全部");
  await click("#pending");
  assert.equal(await rows(), 6);
  await click("#review-4");
  assert.equal(await page.evaluate(() => document.activeElement.id), "review-3");
  expected.reviewed.add(4);
  await click("#pending");
  const snapshot = await download("#save");
  assert.deepEqual(openProgress(JSON.parse(snapshot)), expected);
  await click("#export");
  assert.equal(await at("#abstract").textContent(), reviewSummary(expected));
  assert.equal(await download("#round-csv"), roundCsv(expected));
  await click("#export");
  await click("#names");
  assert.equal(await download("#round-csv"), roundCsv(expected, true));
  await click("#export");
  assert.equal(await download("#csv"), reportCsv(expected.comparison, expected.reviewed));
  await click("#swap");
  await click("#no");
  assert.deepEqual(await data(), expected);
  await click("#previous");
  await click("#yes");
  assert.deepEqual(await data(), initial);

  const list = await work.put("new.json", JSON.stringify(incoming));
  await pick("list", list);
  assert.deepEqual(await data(), recheck(initial, incoming));
  await reset();
  const version = await work.put("two-rounds.json", snapshot);
  await at("#review-file").setInputFiles(version);
  await wait("#round-note", "上次收到");
  assert.deepEqual(await data(), expected);
  await pick("folder", work.path("before"));
  assert.deepEqual(await data(), recheck(expected, initial.left));
  await wait("#summary", "完全一致");
  assert.equal(await rows(), 6);
  assert.equal(await at("#rows input").count(), 0);
  await click("#current");
  assert.equal(await rows(), 10);
  await click("#previous");
  await click("#yes");
  assert.deepEqual((await data()).reviewed, expected.reviewed);
  await reset();
  console.log("Redelivery, two-round review, changing pairs, previous digests, keyboard order, rollback, progress and CSV");
}
