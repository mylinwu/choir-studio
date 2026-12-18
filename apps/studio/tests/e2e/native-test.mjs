import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import path from "node:path";
const port = 32000 + Math.floor(Math.random() * 5000);
const child = spawn(
  path.resolve(
    process.env.CHOIR_BINARY || "src-tauri/target/release/choir-studio.exe",
  ),
  [],
  {
    windowsHide: true,
    env: {
      ...process.env,
      CHOIR_TEST_PROFILE: "1",
      WEBVIEW2_USER_DATA_FOLDER: path.resolve(
        "../../.artifacts/test/webview-" + port,
      ),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        "--remote-debugging-port=" +
        port +
        " --remote-debugging-address=127.0.0.1",
    },
  },
);
child.on("exit", (code) => console.log("process exit", code));
let browser;
try {
  for (let i = 0; i < 125; i++) {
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
  await p.locator("#query").waitFor();
  await p.evaluate(() =>
    new MutationObserver(() => {
      const m = document.querySelector(".toast")?.textContent;
      if (m && m !== window.last) {
        console.log(m);
        window.last = m;
      }
    }).observe(document.body, { childList: true, subtree: true }),
  );
  for (const f of process.argv.slice(2)) {
    let start = Date.now();
    await p.locator("input[type=file]").setInputFiles(f);
    await p.locator(".sheettitle h1").waitFor({ timeout: 170000 });
    console.log(
      "import ms",
      Date.now() - start,
      await p.locator(".meta").innerText(),
    );
    if (f.endsWith("photo.png"))
      assert.match(await p.locator(".sheettitle h1").innerText(), /photo/);
    if (f.endsWith("photo.png") || f.endsWith("Ws-hand-mes.pdf")) {
      await p.getByText("导出", { exact: true }).first().click();
      if (f.endsWith("photo.png")) {
        assert(await p.getByText(/疑似漏识谱表/).count());
        assert(await p.locator(".modal .primary").isDisabled());
        console.log("missing systems blocked");
      } else {
        const checks = p.locator(".modal label input[type=checkbox]");
        for (const i of [2, 3, 4]) await checks.nth(i).check();
        await p.getByText("导出 27 个音频", { exact: true }).waitFor();
        console.log("27 mixes");
      }
      await p.keyboard.press("Escape");
    }
    await p.waitForTimeout(750);
    await p.screenshot({
      path: "../../.artifacts/test/" + path.basename(f) + ".png",
    });
    await p.locator(".play").click();
    await p.waitForFunction(
      () => document.querySelector(".transport small")?.textContent === "00:01",
    );
    await p.locator(".play").click();
    await p.locator("header button").filter({ hasText: "我的歌曲" }).click();
  }
} finally {
  if (browser) await browser.close();
  child.kill();
}
