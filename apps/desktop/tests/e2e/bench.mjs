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
p.setDefaultTimeout(12000);
const click = (txt) => p.getByText(txt, { exact: true }).first().click();
const upload = async (f) => {
  await p.locator("input[type=file]").setInputFiles(f);
  await p.locator(".sheet h1,.sheettitle h1").waitFor({ timeout: 22000 });
};
const snap = async (name) =>
  p.screenshot({ path: "../../.artifacts/test/" + name + ".png" });
try {
  await p.goto("http://127.0.0.1:4198/");
  await p.locator("#query").waitFor();
  await snap("library");
  const begin = performance.now();
  await upload(process.env.TWO);
  await p.locator(".headnote").first().waitFor();
  console.log("import seconds", (performance.now() - begin) / 1000);
  await click("导出");
  await p.locator(".modal .warn input").check();
  const start = performance.now();
  await p.locator(".modal label input").nth(2).check();
  await p.locator(".modal label input").nth(3).check();
  const dl = p.waitForEvent("download", { timeout: 120000 });
  if (process.env.BACKING) await p.locator(".modal label input").nth(4).check();
  await click(process.env.BACKING ? "导出 27 个音频" : "导出 13 个音频");
  await (
    await dl
  ).saveAs(
    process.env.BACKING
      ? "../../.artifacts/test/backing.zip"
      : "../../.artifacts/test/chorus.zip",
  );
  console.log("total seconds", (performance.now() - begin) / 1000);
  console.log("export seconds", (performance.now() - start) / 1000);
} catch (e) {
  await snap("failure");
  console.log(await p.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
