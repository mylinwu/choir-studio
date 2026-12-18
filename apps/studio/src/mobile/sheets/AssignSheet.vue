<script setup lang="ts">
import { storeToRefs } from "pinia";
import { useLibrary } from "../../library";
import { editorKey, need } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const { score: s } = storeToRefs(useLibrary());
const { map, mapRange } = need(editorKey);
</script>
<template>
  <Sheet title="分配声部" @close="emit('close')">
    <div v-if="s" class="m-grid2">
      <label class="m-field"><span>起始小节</span><input v-model.number="map.start" type="number" inputmode="numeric" /></label>
      <label class="m-field"><span>结束小节</span><input v-model.number="map.end" type="number" inputmode="numeric" /></label>
      <label class="m-field"><span>起始偏移（拍）</span><input v-model.number="map.startBeat" type="number" inputmode="decimal" step=".25" min="0" /></label>
      <label class="m-field"><span>结束偏移（0 到小节末）</span><input v-model.number="map.endBeat" type="number" inputmode="decimal" step=".25" min="0" /></label>
    </div>
    <template v-if="s">
      <label class="m-field">
        <span>从</span>
        <select v-model.number="map.source">
          <option v-for="(v, i) in s.voices" :key="i" :value="i">{{ v }}</option>
        </select>
      </label>
      <label class="m-field">
        <span>分配给</span>
        <select v-model.number="map.dest">
          <option v-for="(v, i) in s.voices" :key="i" :value="i">{{ v }}</option>
        </select>
      </label>
      <label class="m-field">
        <span>演唱方式</span>
        <select v-model="map.op">
          <option v-for="o in ['同音齐唱', '低八度', '高八度', '休止']" :key="o">{{ o }}</option>
        </select>
      </label>
    </template>
    <p class="m-hint">替换目标声部在该区间内起奏的音符，可在校对栏撤销。</p>
    <template #footer>
      <button class="m-primary" @click="mapRange">应用到选中小节</button>
    </template>
  </Sheet>
</template>
