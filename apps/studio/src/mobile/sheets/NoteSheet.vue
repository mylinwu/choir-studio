<script setup lang="ts">
import { storeToRefs } from "pinia";
import { Trash2 } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { Q, bar, name } from "../../core";
import { editorKey, need } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const { score: s } = storeToRefs(useLibrary());
const { draft, index, apply } = need(editorKey);
const shift = (n: number) => {
  if (draft.value) draft.value.m = Math.min(127, Math.max(0, draft.value.m + n));
};
const beats = (key: "t" | "d", e: Event) => {
  if (draft.value)
    draft.value[key] = Math.round(+(e.target as HTMLInputElement).value * Q);
};
</script>
<template>
  <Sheet
    v-if="draft && s"
    :title="(draft.m ? name(draft.m) : '休止') + ' · 第 ' + bar(s, draft.t) + ' 小节'"
    @close="emit('close')"
  >
    <label class="m-field">
      <span>声部</span>
      <select v-model.number="draft.v">
        <option v-for="(v, i) in s.voices" :key="i" :value="i">{{ v }}</option>
      </select>
    </label>
    <div class="m-field">
      <span>音高 <b>{{ draft.m ? name(draft.m) : "休止" }}</b>（MIDI {{ draft.m }}）</span>
      <div class="m-row">
        <button v-for="n in [-12, -1, 1, 12]" :key="n" class="m-chip" @click="shift(n)">
          {{ n > 0 ? "+" : "" }}{{ n }}
        </button>
        <button class="m-chip" @click="draft.m = 0">休止</button>
      </div>
    </div>
    <div class="m-grid2">
      <label class="m-field">
        <span>开始拍（从 0）</span>
        <input type="number" inputmode="decimal" step=".25" :value="draft.t / Q" @change="beats('t', $event)" />
      </label>
      <label class="m-field">
        <span>时值（拍）</span>
        <input type="number" inputmode="decimal" step=".25" :value="draft.d / Q" @change="beats('d', $event)" />
      </label>
      <label class="m-field">
        <span>力度</span>
        <input v-model.number="draft.g" type="number" inputmode="decimal" step=".1" min="0" max="2" />
      </label>
    </div>
    <label class="m-check"><input v-model="draft.tie" type="checkbox" />延音至下一音</label>
    <template #footer>
      <div class="m-row">
        <button v-if="index >= 0" class="m-icon" aria-label="删除音符" @click="apply('remove')">
          <Trash2 />
        </button>
        <button v-if="index >= 0" class="m-secondary m-grow" @click="apply('add')">作为新音</button>
        <button class="m-primary m-grow" @click="apply()">应用</button>
      </div>
    </template>
  </Sheet>
</template>
