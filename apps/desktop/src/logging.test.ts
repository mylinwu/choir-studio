// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { createApp } from "vue";
const { invoke, isTauri } = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri }));
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  invoke.mockReset().mockResolvedValue(undefined);
  isTauri.mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("保存中文错误与堆栈，同一异常传递多层时只计一次，取消不计错误", async () => {
  const log = await import("./logging");
  const error = new Error("识谱失败🎵");
  log.reportError(error, "导入");
  log.reportError(error, "外层");
  log.reportError(new Error("已取消"), "取消");
  await log.flushLogs();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith(
    "write_log",
    expect.objectContaining({
      message: "识谱失败🎵",
      stack: error.stack,
      source: "导入",
      level: "error",
    }),
  );
});
it("日志写入失败时保留记录并重试，不产生未处理拒绝", async () => {
  const log = await import("./logging");
  invoke.mockRejectedValueOnce("磁盘已满");
  log.reportError("保存失败", "曲库");
  await log.flushLogs();
  expect(log.logFailure.value).toContain("磁盘已满");
  await vi.advanceTimersByTimeAsync(3000);
  await log.flushLogs();
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(log.logFailure.value).toBe("");
});
it("循环引用错误可以记录，超长消息受限", async () => {
  const log = await import("./logging");
  const obj: any = {};
  obj.self = obj;
  log.reportError(obj, "序列化");
  log.writeLog("warn", "引擎", "a".repeat(20000));
  await log.flushLogs();
  expect(invoke.mock.calls[0][1].message).toBe("无法序列化的错误");
  expect(invoke.mock.calls[1][1].message.length).toBe(8000);
});
it("浏览器预览不尝试调用本地文件日志", async () => {
  isTauri.mockReturnValue(false);
  const log = await import("./logging");
  log.reportError("测试", "浏览器");
  await log.flushLogs();
  expect(invoke).not.toHaveBeenCalled();
});
it("捕获全局错误、异步拒绝、资源失败、Vue 异常和控制台警告", async () => {
  const log = await import("./logging");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  log.installGlobalLogging();
  window.dispatchEvent(
    new ErrorEvent("error", { error: new Error("全局失败") }),
  );
  const rejection = new Event("unhandledrejection");
  Object.assign(rejection, { reason: new Error("异步失败") });
  window.dispatchEvent(rejection);
  const img = document.createElement("img");
  img.setAttribute("src", "missing.png");
  document.body.append(img);
  img.dispatchEvent(new Event("error"));
  const app = createApp({});
  log.installVueLogging(app);
  app.config.errorHandler!(new Error("组件失败"), null, "render");
  console.warn("排版回退");
  await log.flushLogs();
  expect(invoke.mock.calls.map((c) => c[1].source)).toEqual([
    "webview.start",
    "window.error",
    "promise.unhandled",
    "resource.load",
    "vue.render",
    "console.warn",
  ]);
});
