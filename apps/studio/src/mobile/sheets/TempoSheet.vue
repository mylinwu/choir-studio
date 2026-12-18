<script setup lang="ts">
import { computed, ref } from "vue";
import { storeToRefs } from "pinia";
import { Minus, Plus } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { need, playerKey } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const lib = useLibrary();
const { score: s } = storeToRefs(lib);
const { config, loop, from, to, current: measure } = need(playerKey);
const bars = computed(() => (s.value?.bars.length || 1) - 1);
const clamp = (n: number) => Math.min(bars.value, Math.max(1, Math.round(n)));
function setFrom(n: number) {
  from.value = clamp(n);
  to.value = Math.max(from.value, to.value);
}
function setTo(n: number) {
  to.value = clamp(n);
  from.value = Math.min(from.value, to.value);
}
function useBar(end: "from" | "to") {
  if (end === "from") setFrom(measure.value);
  else {
    setTo(measure.value);
    loop.value = true;
  }
}
const written = ref(String(s.value?.tempo[0].b ?? 90));
function applyWritten() {
  const value = +written.value;
  if (!s.value || !(value >= 20 && value <= 300))
    return lib.say("速度需在 20 到 300 之间");
  lib.edit({
    ...s.value,
    tempoSource: "manual",
    issues: s.value.issues.filter(
      (x) => !x.startsWith("未识别速度") && !x.startsWith("未读到数字速度"),
    ),
    tempo: s.value.tempo.map((p, i) => (i ? p : { ...p, b: value })),
  });
  lib.persist();
  lib.say("已设置曲目速度");
}
</script>
<template>
  <Sheet title="速度与循环" @close="emit('close')">
    <div class="m-field">
      <span>练习速度 <b>{{ config.speed }}%</b></span>
      <input v-model.number="config.speed" type="range" min="50" max="150" step="5" aria-label="练习速度" />
      <div class="m-row">
        <button v-for="v in [60, 70, 80, 90, 100]" :key="v" class="m-chip" :class="{ on: config.speed === v }" @click="config.speed = v">
          {{ v }}%
        </button>
      </div>
    </div>
    <div class="m-field">
      <span>移调 <b>{{ config.shift || "原调" }}</b></span>
      <div class="m-stepper">
        <button class="m-icon" aria-label="降低半音" :disabled="config.shift <= -12" @click="config.shift--"><Minus /></button>
        <button class="m-chip" @click="config.shift = 0">原调</button>
        <button class="m-icon" aria-label="升高半音" :disabled="config.shift >= 12" @click="config.shift++"><Plus /></button>
      </div>
    </div>
    <div class="m-field">
      <span>循环小节</span>
      <div class="m-row">
        <label class="m-check"><input v-model="loop" type="checkbox" />开启循环</label>
      </div>
      <div class="m-row">
        <span>起点</span>
        <button class="m-icon" aria-label="起点减一" @click="setFrom(from - 1)"><Minus /></button>
        <b class="m-val">{{ from }}</b>
        <button class="m-icon" aria-label="起点加一" @click="setFrom(from + 1)"><Plus /></button>
        <button class="m-chip" @click="useBar('from')">用当前小节</button>
      </div>
      <div class="m-row">
        <span>终点</span>
        <button class="m-icon" aria-label="终点减一" @click="setTo(to - 1)"><Minus /></button>
        <b class="m-val">{{ to }}</b>
        <button class="m-icon" aria-label="终点加一" @click="setTo(to + 1)"><Plus /></button>
        <button class="m-chip" @click="useBar('to')">用当前小节</button>
      </div>
    </div>
    <div class="m-field">
      <label class="m-check"><input v-model="config.click" type="checkbox" />节拍器</label>
      <label class="m-check"><input v-model="config.count" type="checkbox" />预备一小节</label>
      <label class="m-check"><input v-model="config.expression" type="checkbox" />保留原谱强弱</label>
    </div>
    <div class="m-field">
      <span>曲目速度（♩ 每分钟）</span>
      <form class="m-form" @submit.prevent="applyWritten">
        <input v-model="written" type="number" inputmode="numeric" min="20" max="300" />
        <button class="m-chip">应用</button>
      </form>
    </div>
  </Sheet>
</template>
