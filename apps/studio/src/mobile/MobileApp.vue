<script setup lang="ts">
import { onMounted, onUnmounted, provide, ref, watch } from "vue";
import { LoaderCircle, X } from "lucide-vue-next";
import { useLibrary } from "../library";
import { usePlayer } from "../player";
import { takeIncoming } from "../platform";
import { useEditor } from "../composables/useEditor";
import { usePreferences } from "../composables/usePreferences";
import { editorKey, layersKey, playerKey, type Layers } from "./context";
import Library from "./Library.vue";
import Practice from "./Practice.vue";
import SettingsSheet from "./SettingsSheet.vue";

const lib = useLibrary();
const player = usePlayer(lib);
const sheet = ref("");
const waiting: (() => void)[] = [];
const layers: Layers = {
  sheet,
  open(name) {
    if (!sheet.value) history.pushState({ layer: "sheet" }, "");
    sheet.value = name;
  },
  close() {
    if (!sheet.value) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waiting.push(resolve);
      history.back();
    });
  },
};
const editor = useEditor(lib, player, () => void layers.close());
const { theme } = usePreferences(player);
provide(layersKey, layers);
provide(playerKey, player);
provide(editorKey, editor);

function onPop() {
  if (sheet.value) sheet.value = "";
  else if (lib.current) void lib.close().then((closed) => {
    if (!closed && history.state?.layer !== "score") history.pushState({layer:"score"}, "");
  });
  waiting.splice(0).forEach((resolve) => resolve());
}
// A song opened by importing or copying has no history entry yet, so give it one for the back button.
watch(() => lib.current, () => {
  if (lib.current && history.state?.layer !== "score" && !sheet.value)
    history.pushState({ layer: "score" }, "");
});
let importing = false;
async function importIncoming() {
  if (importing) return;
  importing = true;
  try {
    while (!lib.task && await lib.flush()) {
      const [file] = await takeIncoming();
      if (!file) break;
      await lib.importFile(file);
      if (lib.saveError) break;
    }
  } catch (e) {
    lib.fail(e, "导入分享的文件");
  } finally {
    importing = false;
  }
}
function onVisible() {
  if (document.visibilityState === "visible") void importIncoming();
}
onMounted(async () => {
  window.addEventListener("popstate", onPop);
  document.addEventListener("visibilitychange", onVisible);
  try {
    await lib.init();
    await importIncoming();
  } catch (e) {
    lib.fail(e, "应用初始化");
  }
});
onUnmounted(() => {
  player.stop();
  window.removeEventListener("popstate", onPop);
  document.removeEventListener("visibilitychange", onVisible);
});
</script>
<template>
  <div class="m-app">
    <Practice v-if="lib.score" :key="lib.current" />
    <Library v-else />
    <SettingsSheet
      v-if="sheet === 'settings'"
      v-model:theme="theme"
      @close="layers.close()"
    />
    <div v-if="lib.task" class="m-job" role="status">
      <div class="m-row">
        <LoaderCircle class="spin" /><span class="m-grow">{{ lib.task }}</span>
        <small>{{ lib.elapsed.toFixed(0) }} 秒</small>
        <button class="m-icon" aria-label="取消" @click="lib.cancel">
          <X />
        </button>
      </div>
      <progress :value="lib.progress || undefined" max="1" />
    </div>
    <div v-if="lib.saveError" class="save-warning" role="alert">
      <span>{{ lib.saveError }}</span><button @click="importIncoming()">重试保存</button>
    </div>
    <div v-else-if="lib.message" class="m-toast" role="alert" @click="lib.message = ''">
      {{ lib.message }}
    </div>
  </div>
</template>
