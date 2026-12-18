<script setup lang="ts">
import { ref } from "vue";
import { storeToRefs } from "pinia";
import { Plus, RotateCcw } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { blockers } from "../../inference";
import { editorKey, layersKey, need, playerKey } from "../context";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const lib = useLibrary();
const { score: s } = storeToRefs(lib);
const { setMeter, change } = need(editorKey);
const { reset } = need(playerKey);
const layers = need(layersKey);
const voice = ref("");
function addVoice() {
  const value = voice.value.trim();
  if (!value || !s.value) return;
  lib.edit({ ...s.value, voices: [...s.value.voices, value] });
  reset();
  lib.persist();
  voice.value = "";
  lib.say("已新建声部「" + value + "」，可在「分配」中使用");
}
async function restore() {
  await layers.close();
  change(lib.baseline!.notes);
}
</script>
<template>
  <Sheet title="校对工具" @close="emit('close')">
    <template v-if="s">
      <p v-for="msg in blockers(s)" :key="msg" class="m-note warn">{{ msg }}</p>
      <p class="m-hint">点击乐谱中的音符进行修改，原稿不会改变。{{ s.engine }}</p>
      <label class="m-field">
        <span>起始拍号</span>
        <select :value="s.meter" @change="setMeter(($event.target as HTMLSelectElement).value)">
          <option
            v-for="m in [...new Set([s.meter, '2/4', '3/4', '4/4', '2/2', '6/8', '9/8', '12/8'])]"
            :key="m"
          >
            {{ m }}
          </option>
        </select>
      </label>
      <p class="m-hint">修改拍号会保留当前小节边界，请核对各拍时值。</p>
      <form class="m-form" @submit.prevent="addVoice">
        <input v-model="voice" type="text" placeholder="新声部名称" />
        <button class="m-chip"><Plus />新建声部</button>
      </form>
      <button class="m-item" @click="restore"><RotateCcw />恢复原始音符</button>
    </template>
  </Sheet>
</template>
