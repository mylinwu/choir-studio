<script setup lang="ts">
import { computed } from "vue";
import { name, type Score } from "./core";
import { keyboardTimeline } from "./keyboard";
import { need, playerKey } from "./mobile/context";

const props = defineProps<{ score: Score }>();
const { tick, config, audible } = need(playerKey);
const timeline = computed(() => keyboardTimeline(props.score, config.shift));
const lit = computed(() =>
  timeline.value.active(tick.value, audible.value, config.expression),
);
const black = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12);
const whiteCount = computed(
  () => timeline.value.keys.filter((m) => !black(m)).length,
);
</script>

<template>
  <div class="keyboard" role="group" aria-label="钢琴键盘">
    <div class="legend">
      <span><i class="melody"></i>主旋律</span>
      <span><i class="backing"></i>伴奏</span>
    </div>
    <div class="keys" :style="{ '--count': whiteCount }">
      <div
        v-for="pitch in timeline.keys"
        :key="pitch"
        class="key"
        :class="[{ black: black(pitch) }, lit.get(pitch)]"
        :title="name(pitch)"
      >
        <span v-if="pitch % 12 === 0">{{ name(pitch) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.keyboard {
  flex: none;
  padding: 0 10px 8px;
  border-top: 1px solid var(--line);
  --melody: #2185df;
  --backing: #f59a32;
}
.legend,
.legend span {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.legend {
  gap: 18px;
  font-size: 12px;
  line-height: 24px;
}
.legend i {
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
.keys {
  display: flex;
  margin: auto;
  max-width: calc(var(--count) * 36px);
  height: clamp(44px, 10vh, 100px);
  background: #232832;
  border: 1px solid #232832;
  border-radius: 4px;
}
.key {
  flex: 1;
  min-width: 0;
  display: grid;
  place-items: end center;
  color: #404957;
  background: linear-gradient(#e6ebf1, white 70%);
  border-right: 1px solid #606978;
  border-radius: 0 0 3px 3px;
  box-shadow: inset 0 -3px #0002;
  padding-bottom: 3px;
  font-size: 10px;
}
.black {
  position: relative;
  flex: none;
  width: calc(64% / var(--count));
  margin-inline: calc(-32% / var(--count));
  height: 62%;
  background: linear-gradient(#151820, #363d48);
  border: 1px solid #161921;
  box-shadow:
    0 2px 2px #0004,
    inset 0 -4px #0004;
}
.melody {
  background: var(--melody);
  color: white;
}
.backing {
  background: var(--backing);
  color: #36220d;
}
.both {
  background: linear-gradient(var(--backing) 50%, var(--melody) 50%);
  color: white;
}
</style>
