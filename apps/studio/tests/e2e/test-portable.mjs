import { chromium } from "playwright-core";
import { preview } from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
const server = await preview({
  preview: { port: 4198, host: "127.0.0.1", strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  headless: true,
});
const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
const errors = [];
p.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    console.log(m.text().slice(-300));
});
p.on("pageerror", (e) => {
  console.log("PAGE", e);
  errors.push(e);
});
p.on("response", (r) => {
  if (r.status() >= 400) console.log(r.status(), r.url());
});
p.setDefaultTimeout(12000);
const click = (txt) => p.getByText(txt, { exact: true }).first().click();
const upload = async (f) => {
  await p.locator("input[type=file]").setInputFiles(f);
  await p.locator(".sheet h1,.sheettitle h1").waitFor({ timeout: 24000 });
};
const snap = async (name) =>
  p.screenshot({ path: "../../.artifacts/test/" + name + ".png" });
try {
  await p.context().setOffline(true);
  await p.addInitScript(() => {
    new MutationObserver(() => {
      let t = document.querySelector(".toast")?.textContent;
      if (t && window.lastT !== t) {
        window.lastT = t;
        console.warn(t);
      }
    }).observe(document, { subtree: true, childList: true });
  });
  await p.goto(
    (await import("node:url")).pathToFileURL(
      process.env.CHOIR_WEB || process.cwd() + "/../../.artifacts/web/ChoirStudio-Offline.html",
    ).href,
  );
  await p.locator("#query").waitFor();
  await snap("library");
  await upload(process.env.ONE);
  await p.locator(".headnote").first().waitFor();
  assert.equal(await p.locator(".headnote").count(), 272);
  await p.locator(".play").click();
  await p.waitForFunction(
    () => document.querySelector(".transport small")?.textContent === "00:01",
  );
  await snap("workspace");
  await p.locator(".play").click();
  await click("校对");
  await p.locator(".headnote").first().click({ force: true });
  await click("+1");
  await click("应用");
  await p.keyboard.press("Control+z");
  await click("原谱");
  await p.keyboard.press("3");
  await click("导出");
  await p.locator(".modal label input").nth(2).check();
  await p.locator(".modal label input").nth(3).check();
  const dl = p.waitForEvent("download", { timeout: 120000 });
  if (await p.locator(".modal label.warn input").count())
    await p.locator(".modal label.warn input").check();
  await click("导出 13 个音频");
  await (await dl).saveAs("../../.artifacts/test/portable.zip");
  console.log("13 files exported");
  await p.locator("header button").filter({ hasText: "我的歌曲" }).click();
  await upload(process.env.TWO);
  await p.locator(".headnote").first().waitFor();
  console.log(
    await p.locator(".meta").innerText(),
    await p.locator(".headnote").count(),
  );
  await p.setViewportSize({ width: 1024, height: 680 });
  await snap("narrow");
  await p.reload();
  await p.locator(".song").nth(1).waitFor();
  await upload("../../tests/corpus/bwv10.7.mxl");
  await p.locator(".xml svg").first().waitFor({ timeout: 20000 });
  await click("分享");
  const share = p.waitForEvent("download");
  await click("保存 .choir 工程");
  await (await share).saveAs("../../.artifacts/test/工程.choir");
  await p.locator("header button").filter({ hasText: "我的歌曲" }).click();
  await upload("../../.artifacts/test/工程.choir");
  await p.locator(".xml svg").first().waitFor();
  await click("分享");
  const midi = p.waitForEvent("download");
  await click("导出 MIDI");
  await (await midi).saveAs("../../.artifacts/test/试听.mid");
  await p.locator("header button").filter({ hasText: "我的歌曲" }).click();
  await upload("../../.artifacts/test/试听.mid");
  await p.locator(".xml svg").first().waitFor();
  console.log("MXL→工程→MIDI 已回读");
  assert.equal(errors.length, 0);
  console.log("OK");
} catch (e) {
  await snap("failure");
  console.log(await p.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
