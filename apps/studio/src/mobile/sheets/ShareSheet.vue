<script setup lang="ts">
import { ref } from "vue";
import { storeToRefs } from "pinia";
import { useLibrary } from "../../library";
import { blockers } from "../../inference";
import Sheet from "../Sheet.vue";

const emit = defineEmits<{ close: [] }>();
const lib = useLibrary();
const { score: s } = storeToRefs(lib);
const include = ref(true);
async function share(type: string) {
  try {
    if (type === "mid" && blockers(s.value!).length)
      return lib.say("请先处理严重识谱问题");
    await lib.share(type, include.value);
    emit("close");
  } catch (e) {
    lib.fail(e, "分享工程");
  }
}
</script>
<template>
  <Sheet title="分享与保存工程" @close="emit('close')">
    <label class="m-check"><input v-model="include" type="checkbox" />包含原谱及预览</label>
    <p class="m-hint">
      工程保存声部、速度和修改记录。保存到手机后，可通过其他应用发给团员；在电脑版或其他手机上打开 .choir 即可继续练习。
    </p>
    <template #footer>
      <div class="m-row">
        <button class="m-secondary m-grow" @click="share('mid')">导出 MIDI</button>
        <button class="m-primary m-grow" @click="share('choir')">保存 .choir 工程</button>
      </div>
    </template>
  </Sheet>
</template>
