<script setup lang="ts">
import { computed } from "vue";
import { useLibrary } from "./library";
import { need, playerKey } from "./mobile/context";
import { platform } from "./platform";

const props = defineProps<{ files: number }>();
const lib = useLibrary();
const { rangeOnly, exportFrom: from, exportTo: to, estimate } = need(playerKey);
const bars = computed(() => lib.score!.bars.length - 1);
const size = computed(() => estimate(props.files));
</script>
<template>
  <div class="range">
    <label
      ><span>仅导出选段</span><input v-model="rangeOnly" type="checkbox"
    /></label>
    <div v-if="rangeOnly" class="row">
      第
      <select
        v-model.number="from"
        aria-label="导出起点"
        @change="to = Math.max(from, to)"
      >
        <option v-for="n in bars" :key="n" :value="n">{{ n }}</option></select
      >至
      <select
        v-model.number="to"
        aria-label="导出终点"
        @change="from = Math.min(from, to)"
      >
        <option v-for="n in bars" :key="n" :value="n">{{ n }}</option></select
      >小节
    </div>
    <small v-if="files">预计文件大小约 {{ size.mib }} MiB</small>
    <small v-else>请勾选导出内容，并确认所选声部在该范围内有音符。</small>
    <p
      v-if="files && size.peak > (platform.mobile ? 256 : 768) * 1048576"
      class="warn"
    >
      预计占用较多内存，建议缩短选段、分组导出或使用 MP3。
    </p>
  </div>
</template>
<style scoped>
.range {
  display: grid;
  gap: 6px;
  padding: 10px 0;
}
.range label {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.range select {
  width: auto;
  min-width: 65px;
}
.range small {
  color: var(--sub);
}
</style>
