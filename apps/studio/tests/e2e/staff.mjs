import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  preview: { port: 4204, host: "127.0.0.1", strictPort: true },
});
const b = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(6000);
  p.on("console", (m) => console.log(m.text().slice(0, 130)));
  p.on("pageerror", (e) => console.log(e.message));
  await p.goto("http://127.0.0.1:4204");
  await p
    .locator("input[type=file]")
    .setInputFiles(
      process.env.XML ||
        process.env.USERPROFILE + "/Downloads/the-solid-rock.musicxml",
    );
  await p.waitForTimeout(1500);
  await p.screenshot({ path: "../../.artifacts/test/xml.png" });
  console.log((await p.locator("body").innerText()).slice(0, 240));
  assert(
    await p
      .locator(".xml svg")
      .first()
      .evaluate((x) => x.clientWidth > 450),
  );
  console.log("targets", await p.locator(".playnote").count());
  await p.locator(".playnote").nth(6).click();
  await p.getByText("音符视图", { exact: true }).click();
  await p.locator(".roll").first().waitFor();
  await p.getByText("校对", { exact: true }).first().click();
  await p.locator(".playnote").nth(1).click();
  await p.getByText("+1", { exact: true }).first().click();
  await p.getByText("应用", { exact: true }).first().click();
  await p.locator(".playnote").first().waitFor();
  console.log("ok");
} finally {
  await b.close();
  server.httpServer.close();
}
