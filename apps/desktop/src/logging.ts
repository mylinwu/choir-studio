import { invoke, isTauri } from "@tauri-apps/api/core";
import { ref, type App } from "vue";

export const logFailure = ref("");
type Entry = { level: string; source: string; message: string; stack: string };
const queue: Entry[] = [];
const seen = new WeakSet<object>();
let sending: Promise<void> | undefined;
let installed = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

export function describeError(value: unknown): {
  message: string;
  stack: string;
} {
  try {
    if (value instanceof Error)
      return { message: value.message, stack: value.stack || "" };
    return {
      message:
        typeof value === "string"
          ? value
          : (JSON.stringify(value) ?? String(value)),
      stack: "",
    };
  } catch {
    return { message: "无法序列化的错误", stack: "" };
  }
}
export function writeLog(
  level: "info" | "warn" | "error",
  source: string,
  value: unknown,
) {
  try {
    const detail = describeError(value);
    queue.push({
      level,
      source: source.slice(0, 200),
      message: detail.message.slice(0, 8000),
      stack: detail.stack.slice(0, 16000),
    });
    if (queue.length > 200) {
      queue.shift();
      logFailure.value =
        "日志缓冲区已满，部分旧记录未能保存，请检查磁盘空间后重启程序。";
    }
    void flushLogs();
  } catch {
    /* Error reporting must never interrupt the user's operation. */
  }
}
export function reportError(value: unknown, source: string) {
  if (
    value instanceof Error &&
    (value.name === "AbortError" || value.message === "已取消")
  )
    return;
  if (typeof value === "object" && value !== null) {
    if (seen.has(value)) return;
    seen.add(value);
  }
  writeLog("error", source, value);
}
export function flushLogs(): Promise<void> {
  if (sending) return sending;
  if (!isTauri()) {
    // Browser previews have no native log directory.
    queue.length = 0;
    return Promise.resolve();
  }
  sending = (async () => {
    while (queue.length) {
      const entry = queue[0];
      try {
        await invoke("write_log", entry);
        if (queue[0] === entry) queue.shift();
        logFailure.value = "";
      } catch (e) {
        logFailure.value = "日志写入失败：" + describeError(e).message;
        if (!retryTimer)
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            void flushLogs();
          }, 3000);
        break;
      }
    }
  })().finally(() => {
    sending = undefined;
  });
  return sending;
}
export function installGlobalLogging() {
  if (installed) return;
  installed = true;
  window.addEventListener(
    "error",
    (event: Event) => {
      if (event instanceof ErrorEvent)
        reportError(
          event.error ||
            `${event.message} (${event.filename}:${event.lineno}:${event.colno})`,
          "window.error",
        );
      else {
        const target = event.target as HTMLElement | null;
        writeLog(
          "error",
          "resource.load",
          target?.getAttribute("src") ||
            target?.getAttribute("href") ||
            "资源加载失败",
        );
      }
    },
    true,
  );
  window.addEventListener("unhandledrejection", (event) =>
    reportError(event.reason, "promise.unhandled"),
  );
  for (const level of ["error", "warn"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      writeLog(
        level,
        `console.${level}`,
        args
          .map((a) => {
            const d = describeError(a);
            return d.stack || d.message;
          })
          .join(" "),
      );
    };
  }
  writeLog("info", "webview.start", navigator.userAgent);
}
export function installVueLogging(app: App) {
  app.config.errorHandler = (error, _instance, info) =>
    reportError(error, `vue.${info}`);
}
