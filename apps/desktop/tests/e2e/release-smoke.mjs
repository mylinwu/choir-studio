// 验证实际便携程序与单文件网页，使用隔离测试数据。
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const version = process.env.CHOIR_VERSION;
assert(version, "缺少 CHOIR_VERSION");
const artifacts = path.resolve("../../.artifacts/test/release-smoke");
await fs.mkdir(artifacts, { recursive: true });
const xml = `<?xml version="1.0" encoding="utf-8"?>
<score-partwise version="4.0"><work><work-title>发布验收</work-title></work>
<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions>
<key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>
<clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
</measure></part></score-partwise>`;

async function check(page, native) {
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.locator("#query").waitFor();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByText(`Choir Studio ${version} · 本地离线版`, { exact: false }).waitFor();
  if (native) {
    await page.getByText("本地识谱 · Audiveris 5.11", { exact: false }).waitFor();
    await page.locator(".log-path").waitFor();
    assert.equal(await page.locator(".log-error").count(), 0);
  }
  await page.screenshot({ path: path.join(artifacts, native ? "settings-native.png" : "settings-web.png") });
  await page.keyboard.press("Escape");
  await page.locator("input[type=file]").setInputFiles({
    name: "发布验收.musicxml", mimeType: "application/xml", buffer: Buffer.from(xml),
  });
  await page.locator(".sheettitle h1").waitFor();
  await page.locator(".play").click();
  await page.waitForFunction(() => document.querySelector(".transport small")?.textContent === "00:01");
  await page.locator(".play").click();
  assert.deepEqual(errors, [], "页面运行错误");
}

if (process.env.CHOIR_BINARY) {
  const port = 39000 + Math.floor(Math.random() * 1000);
  const profile = path.join(artifacts, `webview-${port}`);
  const child = spawn(path.resolve(process.env.CHOIR_BINARY), [], {
    windowsHide: true,
    env: { ...process.env, CHOIR_TEST_PROFILE: "1", WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` },
  });
  let startupError;
  child.on("error", (error) => { startupError = error; });
  let browser;
  try {
    for (let i = 0; i < 120; i++) {
      if (startupError) throw startupError;
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        if (pages.some((p) => p.url.includes("tauri.localhost"))) {
          browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
          break;
        }
      } catch {}
    }
    assert(browser, "未发现当前便携程序的 WebView");
    const page = browser.contexts()[0].pages().find((p) => p.url().includes("tauri.localhost"));
    await check(page, true);
    console.log("便携版：版本、识谱组件、日志设置、乐谱导入与试听通过");
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise((resolve) => child.exitCode !== null ? resolve() : child.once("exit", resolve));
    // WebView 子进程可能短暂占用文件，固定目录也会在下一轮重用。
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }).catch(() => {});
  }
}

if (process.env.CHOIR_WEB) {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "msedge" });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(path.resolve(process.env.CHOIR_WEB)).href);
    await check(page, false);
    console.log("离线网页：断网打开、版本、乐谱导入与试听通过");
  } finally {
    await browser.close();
  }
}
