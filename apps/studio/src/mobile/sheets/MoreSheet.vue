<script setup lang="ts">
import { storeToRefs } from "pinia";
import { Download, RotateCcw, RotateCw, Share, SlidersHorizontal } from "lucide-vue-next";
import { useLibrary } from "../../library";
import { layersKey, need } from "../context";
import Sheet from "../Sheet.vue";

defineProps<{ sheetMode: boolean; staff: boolean }>();
const follow = defineModel<boolean>("follow", { required: true });
const only = defineModel<number>("only", { required: true });
const emit = defineEmits<{ close: []; turn: [delta: number] }>();
const { score: s } = storeToRefs(useLibrary());
const layers = need(layersKey);
</script>
<template>
  <Sheet title="更多" @close="emit('close')">
    <button class="m-item" @click="layers.open('export')"><Download />导出练习音频</button>
    <button class="m-item" @click="layers.open('share')"><Share />分享与保存工程</button>
    <button class="m-item" @click="layers.open('mix')"><SlidersHorizontal />声部与音量</button>
    <div class="m-field">
      <label class="m-check"><input v-model="follow" type="checkbox" />播放时乐谱跟随</label>
    </div>
    <label v-if="staff && s" class="m-field">
      <span>五线谱显示声部</span>
      <select v-model.number="only">
        <option :value="-1">全谱</option>
        <option v-for="(v, i) in s.voices" :key="i" :value="i">{{ v }}</option>
      </select>
    </label>
    <div v-if="sheetMode" class="m-field">
      <span>原谱方向</span>
      <div class="m-row">
        <button class="m-chip" @click="emit('turn', -90)"><RotateCcw />左转</button>
        <button class="m-chip" @click="emit('turn', 90)"><RotateCw />右转</button>
        <button v-if="s?.imageRotation" class="m-chip" @click="emit('turn', 0)">
          {{ s.imageRotation }}° 回正
        </button>
      </div>
    </div>
  </Sheet>
</template>
