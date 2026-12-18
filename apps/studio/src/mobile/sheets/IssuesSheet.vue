<script setup lang="ts">
import { storeToRefs } from "pinia";
import { AlertCircle } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { layersKey, need, playerKey } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const { issues } = storeToRefs(useLibrary());
const { go, current: measure } = need(playerKey);
const layers = need(layersKey);
async function jump(text: string) {
  await layers.close();
  go(+(text.match(/第 (\d+)/)?.[1] || measure.value));
}
</script>
<template>
  <Sheet :title="issues.length ? '待确认 · ' + issues.length : '校对提示'" @close="emit('close')">
    <p v-if="!issues.length" class="m-hint">未检出异常。</p>
    <button v-for="(a, i) in issues" :key="i" class="m-issue" @click="jump(a)">
      <AlertCircle />{{ a }}
    </button>
    <template v-if="issues.length" #footer>
      <button class="m-primary" @click="layers.open('export')">确认并导出</button>
    </template>
  </Sheet>
</template>
