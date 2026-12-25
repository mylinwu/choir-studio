<script setup lang="ts">
import ExportRange from "../../ExportRange.vue";
import { computed, ref } from "vue";
import { storeToRefs } from "pinia";
import { Download } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { check } from "../../core";
import { blockers } from "../../inference";
import { variants } from "../../sound";
import { layersKey, need, playerKey } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const lib = useLibrary();
const { score: s, issues } = storeToRefs(lib);
const { config, preset, exportAudio, solo, rangeOnly, loop } = need(playerKey);
rangeOnly.value = loop.value;
const layers = need(layersKey);
const modes = computed(() => [
  singers.value.length === 1 ? "旋律" : "完整合唱", "独立声部", "突出声部", "缺声部练习",
  ...(s.value?.accompaniment?.length ? ["仅伴奏", singers.value.length === 1 ? "旋律含伴奏" : "合唱含伴奏"] : []),
]);
const singers = computed(() =>
  s.value!.voices
    .map((name, i) => ({ name, i }))
    .filter((x) => !s.value!.accompaniment?.includes(x.i)),
);
const mode = ref(0);
const voice = ref(
  singers.value.find((x) => x.i === solo.value)?.i ?? singers.value[0].i,
);
const approved = ref(false);
const stop = computed(() => blockers(s.value!));
const groups = computed(() => [
  mode.value === 0 || mode.value === 5,
  mode.value === 1,
  mode.value === 2,
  mode.value === 3,
  mode.value >= 4,
]);
const choice = computed(() => {
  const score = s.value!;
  const list = variants(score.voices, groups.value, score.accompaniment);
  if (mode.value === 4) return list.find(f => f.path.startsWith("04-"));
  if (mode.value === 5) return list.find(f => f.path.startsWith("05-"));
  return mode.value === 0
    ? list[0]
    : list.find((f) => f.path.split("/")[1]?.startsWith(voice.value + 1 + "-"));
});
async function start() {
  const score = s.value!;
  try {
    check(score);
    if (stop.value.length) return lib.say(stop.value[0]);
  } catch (e) {
    return lib.fail(e, "导出前校验");
  }
  if (issues.value.length && !approved.value) return lib.say("请先确认校对提示");
  if (!choice.value) return lib.say("请选择要导出的声部");
  preset.groups = groups.value;
  const path = choice.value.path;
  await layers.close();
  void exportAudio(path);
}
</script>
<template>
  <Sheet title="导出练习音频" @close="emit('close')">
    <ExportRange :files="1" />
    <p v-for="msg in stop" :key="msg" class="m-note warn">{{ msg }}</p>
    <div class="m-field">
      <span>内容</span>
      <div class="m-seg wrap">
        <button v-for="(t, i) in modes" v-show="singers.length > 1 || i === 0 || i >= 4" :key="t" :class="{ on: mode === i }" @click="mode = i">
          {{ t }}
        </button>
      </div>
    </div>
    <div v-if="mode > 0 && mode < 4" class="m-field">
      <span>声部</span>
      <div class="m-chips wrapped">
        <button v-for="x in singers" :key="x.i" :class="{ on: voice === x.i }" @click="voice = x.i">
          {{ x.name }}
        </button>
      </div>
    </div>
    <div class="m-field">
      <span>格式</span>
      <div class="m-seg">
        <button :class="{ on: preset.format === 'mp3' }" @click="preset.format = 'mp3'">MP3</button>
        <button :class="{ on: preset.format === 'wav' }" @click="preset.format = 'wav'">WAV</button>
      </div>
    </div>
    <label v-if="preset.format === 'mp3'" class="m-field">
      <span>比特率</span>
      <select v-model.number="preset.bitrate">
        <option v-for="r in [128, 192, 256, 320]" :key="r" :value="r">{{ r }} kbps</option>
      </select>
    </label>
    <label class="m-check"><input v-model="config.count" type="checkbox" />预备一小节</label>
    <label class="m-check"><input v-model="config.expression" type="checkbox" />保留强弱</label>
    <p class="m-hint">
      {{ config.tone }} · {{ config.speed }}% · 移调 {{ config.shift || "原调" }} ·
      {{ config.click ? "含节拍器" : "无节拍器" }}。手机端一次导出一份音频；批量导出请使用电脑版。
    </p>
    <label v-if="issues.length" class="m-check warn">
      <input v-model="approved" type="checkbox" />已核对 {{ issues.length }} 项校对提示，按当前版本导出
    </label>
    <template #footer>
      <button class="m-primary" :disabled="!!lib.task || !!stop.length" @click="start">
        <Download />生成并保存
      </button>
    </template>
  </Sheet>
</template>
