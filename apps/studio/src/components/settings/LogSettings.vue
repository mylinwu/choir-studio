<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Folder } from "lucide-vue-next";
import { invoke } from "@tauri-apps/api/core";
import { useLibrary } from "../../library";
import { platform } from "../../platform";
import { flushLogs, logFailure, reportError } from "../../logging";

const lib = useLibrary();
type LogInfo = {
  path: string;
  errors: number;
  warnings: number;
  bytes: number;
};
const logs = ref<LogInfo>();
const logBusy = ref(false);
const logInfoError = ref("");
async function refreshLogs() {
  if (!platform.tauri) return;
  logInfoError.value = "";
  try {
    await flushLogs();
    logs.value = await invoke<LogInfo>("log_info");
  } catch (e) {
    logInfoError.value = "无法读取日志信息：" + String(e);
    reportError(e, "读取日志信息");
  }
}
async function openLogs() {
  if (logBusy.value) return;
  logBusy.value = true;
  try {
    await flushLogs();
    await invoke("open_log_folder");
    await refreshLogs();
  } catch (e) {
    lib.fail(e, "打开日志文件夹");
  } finally {
    logBusy.value = false;
  }
}

onMounted(refreshLogs);
</script>
<template>
          <div class="log-settings">
            <div class="row">
              <span>故障诊断日志</span>
              <div class="spacer"></div>
              <button
                v-if="platform.logFolder"
                :disabled="logBusy"
                @click="openLogs"
              >
                <Folder :size="16" />{{ logBusy ? "正在打开…" : "打开日志文件夹" }}
              </button>
            </div>
            <p v-if="logs" class="hint log-path">{{ logs.path }}</p>
            <p v-if="logs" class="hint">
              保留日志中：{{ logs.errors }} 条错误 · {{ logs.warnings }} 条警告
              · {{ (logs.bytes / 1024).toFixed(1) }} KB
              <button class="log-refresh" @click="refreshLogs">刷新统计</button>
            </p>
            <p class="hint">
              {{
                platform.logFolder
                  ? "自动记录运行异常，最多保留约 12 MB。遇到问题后，请将此文件夹压缩发给开发者，并说明操作步骤和发生时间。"
                  : platform.tauri
                    ? "自动记录运行异常，最多保留约 12 MB。手机版无法直接打开日志文件夹，请向开发者说明操作步骤和发生时间。"
                    : "请在桌面版中打开本地日志文件夹。"
              }}
            </p>
            <p class="hint">
              日志仅保存在本机，不会自动上传；可能包含文件路径和错误详情，发送前可检查内容。
            </p>
            <p
              v-if="logFailure || logInfoError"
              class="hint log-error"
              role="alert"
            >
              {{ logFailure || logInfoError }}
            </p>
          </div>
</template>
