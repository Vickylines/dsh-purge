// Measure the menu action independently of browser startup and page loading.
// Run tools/scale-baseline.mjs first to create the 1.1 comparison page.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright-core";

const [engine = "chromium", output] = process.argv.slice(2);
const browser = await ({ chromium, firefox, webkit })[engine].launch({
  executablePath: engine === "chromium" ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH : undefined,
});
const versions = { v11: ".preview/reader-comparison/streams.html", v12: "dist/handoff.html" };
const results = { engine, version: browser.version(), runs: { v11: [], v12: [] } };
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  await page.addInitScript(() => {
    document.addEventListener("click", event => {
      if (!event.target.closest("#example")) return;
      const start = performance.now();
      const table = document.querySelector("#rows");
      const observer = new MutationObserver(() => {
        if (!table.offsetHeight || table.childElementCount !== 9) return;
        observer.disconnect();
        window.opened = { ms: +(performance.now() - start).toFixed(2) };
      });
      observer.observe(table, { childList: true });
    }, true);
  });
  for (let run = 0; run < 12; run++) {
    const order = Object.keys(versions);
    for (const key of run % 2 ? order.reverse() : order) {
      await page.goto(pathToFileURL(resolve(versions[key])).href);
      await page.locator("#example").click();
      await page.waitForFunction(() => window.opened);
      assert.match(await page.locator("#summary").innerText(), /9 处差异/);
      assert.equal(await page.locator(".record-toggle").count(), 9);
      results.runs[key].push(await page.evaluate(() => window.opened.ms));
    }
  }
  assert.deepEqual(issues, []);
  for (const [key, values] of Object.entries(results.runs)) {
    const sorted = values.slice().sort((a, b) => a - b);
    console.log(key, "median ms", (sorted[5] + sorted[6]) / 2);
  }
  if (output) await writeFile(output, JSON.stringify(results, null, 2) + "\n");
} finally {
  await browser.close();
}
