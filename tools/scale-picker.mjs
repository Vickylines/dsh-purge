import { firefox } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Observe selection alone, then repeat with only the path list copied.
const base = resolve(process.argv[2] ?? ".preview/redelivery-test", "received");
const browser = await firefox.launch();
try {
  const page = await browser.newPage();
  const summary = [];
  for (let k = 1; k <= 6; k++) {
    for (const mode of k % 2 ? ["idle", "names"] : ["names", "idle"]) {
      const url = pathToFileURL(resolve("tools/picker.html"));
      url.search = mode;
      await page.goto(url.href);
      await page.locator("input").setInputFiles(base);
      await page.waitForFunction(() => Boolean(window.measure));
      summary.push({ k, mode, ...await page.evaluate(() => window.measure) });
    }
  }
  console.log(JSON.stringify({ e: "firefox", version: browser.version(), summary }, null, 2));
} finally {
  await browser.close();
}
