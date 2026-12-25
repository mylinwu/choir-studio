<script setup lang="ts">
import { computed, ref } from "vue";
import type { PracticeSection } from "./core";
import { useLibrary } from "./library";
import { need, playerKey } from "./mobile/context";

const emit = defineEmits<{ close: [] }>();
const lib = useLibrary();
const player = need(playerKey);
const { config, from, to, solo, target, automatic } = player;
const score = computed(() => lib.score!);
const singers = computed(() =>
  score.value.voices
    .map((name, i) => ({ name, i }))
    .filter((v) => !score.value.accompaniment?.includes(v.i)),
);
const sections = computed(() => score.value.sections ?? []);
const preferred = solo.value < 0 ? target.value : solo.value;
const voice = ref(
  singers.value.find((v) => v.i === preferred)?.i ?? singers.value[0]?.i,
);
const name = ref("");
const hint = ref("");
function current(): PracticeSection {
  return {
    name: name.value.trim(),
    hint: hint.value.trim(),
    from: from.value,
    to: to.value,
    speed: config.speed,
    voice: voice.value,
  };
}
function save() {
  const section = current();
  if (!section.name) return lib.say("请输入段落名称");
  if (!score.value.voices[section.voice]) return lib.say("请先设置演唱声部");
  lib.edit({ ...score.value, sections: [...sections.value, section] });
  name.value = hint.value = "";
}
function remove(index: number) {
  lib.edit({
    ...score.value,
    sections: sections.value.filter((_, i) => i !== index),
  });
}
function start(section: PracticeSection, auto = false, stage = 0) {
  if (score.value.accompaniment?.includes(section.voice))
    return lib.say("该声部已改为伴奏，请重新选择演唱声部");
  emit("close");
  void player.rehearse(section, auto, stage);
}
</script>
<template>
  <div class="sections">
    <div v-for="(p, i) in sections" :key="i" class="saved">
      <button class="load" @click="start(p)">
        <strong>{{ p.name }}</strong>
        <small
          >第 {{ p.from }}–{{ p.to }} 小节 · {{ score.voices[p.voice] }} ·
          {{ p.speed }}%</small
        >
        <span v-if="p.hint">{{ p.hint }}</span>
      </button>
      <button v-if="score.voices.length > 1" @click="start(p, true)">
        渐进
      </button>
      <button :aria-label="'删除段落 ' + p.name" @click="remove(i)">
        删除
      </button>
    </div>
    <label
      >循环小节
      <span>
        <select
          v-model.number="from"
          aria-label="段落起点"
          @change="to = Math.max(from, to)"
        >
          <option v-for="n in score.bars.length - 1" :key="n" :value="n">
            {{ n }}
          </option>
        </select>
        至
        <select
          v-model.number="to"
          aria-label="段落终点"
          @change="from = Math.min(from, to)"
        >
          <option v-for="n in score.bars.length - 1" :key="n" :value="n">
            {{ n }}
          </option>
        </select>
      </span>
    </label>
    <label
      >目标声部
      <select v-model.number="voice">
        <option v-for="v in singers" :key="v.i" :value="v.i">
          {{ v.name }}
        </option>
      </select>
    </label>
    <label
      >跟练速度
      <select v-model.number="config.speed">
        <option v-for="i in 21" :key="i" :value="45 + i * 5">
          {{ 45 + i * 5 }}%
        </option>
      </select>
    </label>
    <div v-if="score.voices.length > 1" class="steps">
      <button @click="start(current())">突出</button>
      <button @click="start(current(), false, 1)">合唱</button>
      <button @click="start(current(), false, 2)">缺声自测</button>
    </div>
    <button v-if="automatic" @click="automatic = false">停止自动切换</button>
    <button v-else-if="score.voices.length > 1" @click="start(current(), true)">
      渐进跟练 · 每两遍切换，最后保持自测
    </button>
    <input
      v-model="name"
      maxlength="60"
      placeholder="段落名称"
      aria-label="段落名称"
    />
    <input
      v-model="hint"
      maxlength="180"
      placeholder="给团员的提示（选填）"
      aria-label="段落提示"
    />
    <button class="primary" :disabled="!name.trim()" @click="save">
      保存到工程
    </button>
    <small
      >点击已保存的段落即可循环跟练。分享 .choir 工程时会附带这些段落。</small
    >
  </div>
</template>
<style scoped>
.sections {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
}
.sections label,
.saved,
.steps {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.sections select {
  width: auto;
  max-width: 60%;
}
.sections label span select {
  max-width: none;
}
.sections input {
  width: 100%;
}
.sections button {
  white-space: normal;
  background: var(--side);
  justify-content: center;
  padding: 8px;
  border-radius: 7px;
}
.sections button.primary {
  background: var(--blue);
  color: white;
}
.sections small {
  color: var(--sub);
}
.saved .load {
  display: grid;
  flex: 1;
  text-align: left;
  justify-content: start;
  white-space: normal;
  overflow-wrap: anywhere;
  min-width: 0;
}
.steps button {
  flex: 1;
}
</style>
