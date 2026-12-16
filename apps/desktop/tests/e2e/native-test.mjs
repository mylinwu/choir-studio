import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import path from "node:path";
const port = 32000 + Math.floor(Math.random() * 5000);
const child = spawn(
  path.resolve("../../release/Windows/ChoirStudio.exe"),
  [],
  {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        "--remote-debugging-port=" +
        port +
        " --remote-debugging-address=127.0.0.1",
    },
  },
);
let browser;
try {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      let pages = await (
        await fetch("http://127.0.0.1:" + port + "/json/list")
      ).json();
      if (pages.some((x) => x.url.includes("tauri.localhost"))) {
        browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
        break;
      }
    } catch {}
  }
  assert(browser, "未发现本次启动的 WebView");
  const p = browser
    .contexts()[0]
    .pages()
    .find((x) => x.url().includes("tauri.localhost"));
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => console.log("PAGE ERROR", e));
  p.on("console", (m) => console.log(m.text().slice(-220)));
  try {
    await p.locator(".song").nth(1).waitFor();
    if(process.env.RETIRE_TEST){
      const row=p.locator(".song").filter({hasText:"HallelujahChorus_Henning_Tr"});
      if(await row.count()===1){
        await row.locator('button[title="更多"]').click();
        await p.getByText("移到回收站",{exact:true}).click();
        await p.locator('.song').nth(2).waitFor({state:'detached'})
      }
    }
    console.log("library", await p.locator(".grid.song").count());
    await p
      .locator(".song")
      .filter({ hasText: "我家乃在天" })
      .first()
      .locator("button")
      .first()
      .click();
    await p.locator('button[title="上一小节"]').click();
    await p.locator(".play").click();
    await p.waitForFunction(
      () => document.querySelector(".transport small")?.textContent === "00:01",
    );
    await p.locator(".play").click();
    console.log("PLAY", await p.locator(".transport").innerText());
    await p.screenshot({ path: "../../.artifacts/test/windows.png" });
    await p.locator("header button").filter({ hasText: "我的歌曲" }).click();
    if (process.env.TWO) {
      await p.locator("input[type=file]").setInputFiles(process.env.TWO);
      await p.locator(".sheettitle h1").waitFor();
      console.log("PDF", await p.locator(".meta").innerText());
    }
  } catch (e) {
    console.log(await p.locator("body").innerText());
    throw e;
  }
} finally {
  if (browser) await browser.close();
  child.kill();
}
