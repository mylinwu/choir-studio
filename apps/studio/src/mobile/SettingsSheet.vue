<script setup lang="ts">
import { version as appVersion } from "../../package.json";
import LogSettings from "../components/settings/LogSettings.vue";
import { playerKey, need } from "./context";
import { platform } from "../platform";
import Sheet from "./Sheet.vue";
import { tones } from "../sound";

const theme = defineModel<string>("theme", { required: true });
const emit = defineEmits<{ close: [] }>();
const { config } = need(playerKey);
</script>
<template>
  <Sheet title="设置" @close="emit('close')">
    <div class="m-field">
      <span>外观</span>
      <div class="m-seg">
        <button
          v-for="t in ['系统', '浅色', '深色']"
          :key="t"
          :class="{ on: theme === t }"
          @click="theme = t"
        >
          {{ t }}
        </button>
      </div>
    </div>
    <label class="m-field">
      <span>默认音色</span>
      <select v-model="config.tone">
        <option v-for="t in tones" :key="t">
          {{ t }}
        </option>
      </select>
    </label>
    <label class="m-check">
      <input v-model="config.naturalPiano" type="checkbox" />
      柔和钢琴 · 自然演奏
    </label>
    <p v-if="platform.imageOmr" class="m-note">
      图片和扫描 PDF 使用 Dolce 离线识谱，五线谱照片也可用 homr 识别。
    </p>
    <p v-else class="m-note">
      手机端不包含照片和扫描件识谱（Audiveris）。请在电脑版识谱并校对，再通过 .choir
      工程导入手机。
    </p>
    <LogSettings />
    <p class="m-hint">
      Choir Studio {{ appVersion }} · 本地离线版，不上传任何数据。
    </p>
    <p class="m-hint">
      Salamander Grand Piano © Alexander Holm · CC BY 3.0<br />MuPDF © Artifex
      Software · AGPL-3.0
    </p>
  </Sheet>
</template>
