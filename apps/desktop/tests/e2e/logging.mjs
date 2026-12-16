// Run npm run build, then cargo build --features custom-protocol.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

const port = 39000 + Math.floor(Math.random() * 1000);
const child = spawn(
  path.resolve("src-tauri/target/debug/choir-studio.exe"),
  [],
  {
    windowsHide: true,
    env: {
      ...process.env,
      CHOIR_TEST_PROFILE: "1",
      WEBVIEW2_USER_DATA_FOLDER: path.resolve(
        `../../.artifacts/test/log-webview-${port}`,
      ),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
    },
  },
);
let browser;
try {
  for (let i = 0; i < 120; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    try {
      const pages = await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
      ).json();
      if (pages.some((p) => p.url.includes("tauri.localhost"))) {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        break;
      }
    } catch {}
  }
  assert(browser, "未发现测试 WebView");
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(15000);
  await page.waitForURL(/tauri\.localhost/);
  await page.locator("#query").waitFor();
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("日志验收：全局异常🎵");
    }, 0);
    void Promise.reject(new Error("日志验收：异步拒绝"));
    document
      .querySelector("#app")
      .__vue_app__.config.errorHandler(
        new Error("日志验收：Vue异常"),
        null,
        "render",
      );
  });
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "损坏工程.choir",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("broken project"),
    });
  await page.locator(".toast").waitFor();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.locator(".log-path").waitFor();
  await page.waitForFunction(() =>
    /[4-9]\d* 条错误/.test(document.querySelector(".log-settings").textContent),
  );
  const logDir = await page.locator(".log-path").textContent();
  const rows = (await fs.readFile(path.join(logDir, "choir.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map(JSON.parse);
  for (const source of ["window.error", "promise.unhandled", "vue.render"])
    assert(
      rows.some((r) => r.source === source),
      source,
    );
  assert(
    rows.some((r) => r.source.startsWith("读取 ") && r.level === "error"),
    "业务导入错误",
  );
  assert(
    rows.some(
      (r) => r.message.includes("全局异常🎵") && r.stack.includes("Error:"),
    ),
    "中文及堆栈",
  );
  assert(
    rows.every((r) => r.session && r.version && r.timestamp),
    "环境及会话字段",
  );
  await page
    .getByRole("button", { name: "打开日志文件夹", exact: true })
    .click();
  await page
    .getByRole("button", { name: "打开日志文件夹", exact: true })
    .waitFor();
  assert(!(await page.locator(".log-error").count()), "打开文件夹无错误");
  await page.locator(".toast").waitFor({ state: "hidden" });
  const artifacts = path.resolve("../../.artifacts/test");
  await fs.mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, "logging-settings.png") });
  await page.setViewportSize({ width: 1024, height: 680 });
  const bounds = await page.locator(".modal").boundingBox();
  assert(
    bounds.x >= 0 && bounds.y >= 0 && bounds.y + bounds.height <= 681,
    "窄屏弹框边界",
  );
  assert(
    await page
      .locator(".log-path")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
    "长路径换行",
  );
  await page.screenshot({
    path: path.join(artifacts, "logging-settings-narrow.png"),
  });
  console.log(
    JSON.stringify({
      logDir,
      records: rows.length,
      errors: rows.filter((r) => r.level === "error").length,
      result: "原生错误捕获、落盘、统计、文件夹入口及窄屏检查通过",
    }),
  );
} finally {
  if (browser) await browser.close();
  child.kill();
}
