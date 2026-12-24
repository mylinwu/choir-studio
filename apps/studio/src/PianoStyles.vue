<script setup lang="ts">
import type { PianoStyle } from "./core";

const reverb = defineModel<number>("reverb", { required: true });
defineProps<{
  current?: PianoStyle;
  canUndo: boolean;
  revised?: boolean;
  loading: boolean;
  playing: boolean;
}>();
defineEmits<{ select: [style: PianoStyle]; undo: []; play: [] }>();
const styles = [
  { id: "classic", name: "经典柱式", detail: "低音与和弦交替" },
  { id: "arpeggio", name: "流动分解", detail: "逐音展开和弦" },
  { id: "alberti", name: "阿尔贝蒂", detail: "低 · 高 · 中 · 高" },
  { id: "wide", name: "宽距琶音", detail: "五度向上跨八度" },
  { id: "triplet", name: "三连分解", detail: "每拍三个音" },
  { id: "wave", name: "往返分解", detail: "逐级上行再回落" },
  { id: "ballad", name: "抒情长音", detail: "整小节延音" },
  { id: "jazz", name: "爵士切分", detail: "反拍七和弦" },
] as const;
</script>

<template>
  <div class="piano-styles" role="group" aria-label="钢琴伴奏风格">
    <div class="style-head">
      <span aria-live="polite">{{ loading ? "正在合成…" : "伴奏风格" }}</span>
      <button @click="$emit('play')">
        {{ loading ? "取消" : playing ? "暂停" : "播放" }}
      </button>
      <button v-if="canUndo" @click="$emit('undo')">撤销切换</button>
    </div>
    <label class="room">
      钢琴混响
      <select v-model.number="reverb">
        <option :value="0">关闭</option>
        <option :value="15">轻微</option>
        <option :value="30">自然</option>
        <option :value="55">浓郁</option>
      </select>
    </label>
    <span v-if="revised" class="revision-hint"
      >点当前风格可重新配和弦。重配会替换伴奏，可在离开曲目前撤销。</span
    >
    <button
      v-for="style in styles"
      :key="style.id"
      :aria-pressed="(current ?? 'classic') === style.id"
      @click="$emit('select', style.id)"
    >
      <strong>{{ style.name }}</strong>
      <span>{{ style.detail }}</span>
    </button>
  </div>
</template>

<style scoped>
.piano-styles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin: 8px 0;
}
.room {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}
.room select {
  min-height: 34px;
  min-width: 45%;
}
.revision-hint {
  grid-column: 1 / -1;
  font-size: 12px;
  color: var(--sub);
}
.style-head {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  font-size: 13px;
}
.style-head span {
  margin-right: auto;
}
.style-head button {
  padding: 4px;
  color: var(--blue);
  font-size: 12px;
}
.piano-styles > button {
  display: grid;
  gap: 2px;
  text-align: left;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  min-height: 54px;
  white-space: normal;
  line-height: 1.4;
}
.piano-styles > button span {
  font-size: 11px;
  color: var(--sub);
}
.piano-styles > button[aria-pressed="true"] {
  border-color: var(--blue);
  background: color-mix(in srgb, var(--blue) 9%, var(--bg));
  color: var(--blue);
}
</style>
