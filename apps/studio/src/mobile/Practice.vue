<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  LoaderCircle,
  Pause,
  Play,
  Piano,
  Plus,
  Redo2,
  Repeat2,
  SkipBack,
  SkipForward,
  Star,
  Undo2,
} from "lucide-vue-next";
import { useLibrary } from "../library";
import { clock, colors, type Note } from "../core";
import { reportError } from "../logging";
import ScoreView from "../ScoreView.vue";
import PianoKeyboard from "../PianoKeyboard.vue";
import { editorKey, layersKey, need, playerKey } from "./context";
import PracticeSections from "../PracticeSections.vue";
import Sheet from "./Sheet.vue";
import MixSheet from "./sheets/MixSheet.vue";
import TempoSheet from "./sheets/TempoSheet.vue";
import MoreSheet from "./sheets/MoreSheet.vue";
import ExportSheet from "./sheets/ExportSheet.vue";
import ShareSheet from "./sheets/ShareSheet.vue";
import NoteSheet from "./sheets/NoteSheet.vue";
import AssignSheet from "./sheets/AssignSheet.vue";
import IssuesSheet from "./sheets/IssuesSheet.vue";
import ProofSheet from "./sheets/ProofSheet.vue";

const lib = useLibrary();
const { score: s, item, issues } = storeToRefs(lib);
const layers = need(layersKey);
const sheet = layers.sheet;
const player = need(playerKey);
const {
  config,
  playing,
  loading,
  tick,
  solo,
  keyboardVisible,
  loop,
  from,
  to,
  time,
  current: measure,
  play,
  seek,
  go,
  reset,
  practice,
} = player;
const { draft, undo, redo, map, editAt, back, newNote } = need(editorKey);

const tabs = computed(() => [
  ...(s.value?.pages.length ? ["原谱"] : []),
  "五线谱",
  "音符视图",
  "校对",
]);
const saved = localStorage.getItem("score-view-" + lib.current);
const inferredImage = computed(() => ["Audiveris", "homr"].includes(s.value?.engine || ""));
const tab = ref(
  saved === "五线谱" ||
    saved === "音符视图" ||
    (saved === "原谱" && s.value?.pages.length)
    ? saved
    : s.value?.pages.length && s.value.engine !== "homr"
      ? "原谱"
      : "五线谱",
);
const follow = ref(true);
const only = ref(-1);
const page = ref(0);
const pages = ref(1);
const zooms = ref({ staff: 60, sheet: 100, roll: 100 });
const kind = computed(() => {
  const score = s.value!;
  if (
    tab.value === "五线谱" ||
    (tab.value === "校对" &&
      (!score.pages.length || inferredImage.value))
  )
    return "staff";
  return tab.value === "音符视图" || !score.pages.length ? "roll" : "sheet";
});
const zoom = computed(() => zooms.value[kind.value]);
function zoomBy(step: number) {
  const [lo, hi] = kind.value === "staff" ? [30, 200] : [60, 250];
  zooms.value[kind.value] = Math.min(hi, Math.max(lo, zoom.value + step * 10));
}
const sheetMode = computed(
  () =>
    !!s.value?.pages.length &&
    tab.value !== "五线谱" &&
    tab.value !== "音符视图" &&
    !(tab.value === "校对" && inferredImage.value),
);
function turnSheet(delta: number) {
  const score = s.value;
  if (!score) return;
  const angle =
    delta === 0
      ? 0
      : ((((score.imageRotation || 0) + delta) % 360) + 360) % 360;
  lib.edit({ ...score, imageRotation: angle || undefined });
}
watch(tab, () => {
  page.value = 0;
  if (lib.current && tab.value !== "校对")
    localStorage.setItem("score-view-" + lib.current, tab.value);
  draft.value = undefined;
});
watch(draft, (d) => {
  if (d) layers.open("note");
  else if (sheet.value === "note") void layers.close();
});
watch(sheet, (v) => {
  if (!v && draft.value) draft.value = undefined;
});

const bars = computed(() => (s.value?.bars.length || 1) - 1);
const meta = computed(() =>
  [
    s.value!.key,
    s.value!.meter,
    s.value!.voices.length -
      (s.value!.accompaniment?.length || 0) +
      " 声部",
    bars.value + " 小节",
  ]
    .filter(Boolean)
    .join(" · "),
);
function toggleSolo(i: number) {
  if (solo.value === i) reset();
  else practice(i, "solo");
}
function pick(n: Note) {
  if (tab.value === "校对") editAt(n);
  else seek(n.t);
}
function layoutFailed(err: unknown) {
  reportError(err, "五线谱排版");
  tab.value = "音符视图";
  lib.say("五线谱排版失败，已切换音符视图");
}
const leave = () => layers.close().then(() => history.back());
function fav() {
  if (!item.value) return;
  item.value.fav = !item.value.fav;
  lib.persist();
}
function openAssign() {
  map.value.startBeat = map.value.endBeat = 0;
  map.value.start = map.value.end = measure.value;
  layers.open("assign");
}
</script>
<template>
  <div v-if="s" class="m-screen m-practice">
    <div class="m-top">
      <button class="m-icon" aria-label="返回曲库" @click="leave">
        <ArrowLeft />
      </button>
      <div class="m-grow m-title">
        <strong>{{ s.title }}</strong>
        <small>{{ meta }}</small>
      </div>
      <button class="m-icon" aria-label="收藏" @click="fav">
        <Star :fill="item?.fav ? '#E6B053' : 'none'" />
      </button>
      <button class="m-icon" aria-label="更多" @click="layers.open('more')">
        <Ellipsis />
      </button>
    </div>

    <div class="m-tabs">
      <div class="m-chips m-grow">
        <button
          v-for="t in tabs"
          :key="t"
          :class="{ on: tab === t }"
          @click="tab = t"
        >
          {{ t }}<b v-if="t === '校对' && issues.length" class="m-badge">{{ issues.length }}</b>
        </button>
      </div>
      <template v-if="pages > 1">
        <button
          class="m-icon"
          aria-label="上一页"
          :disabled="page === 0"
          @click="
            follow = false;
            page--;
          "
        >
          <ChevronLeft />
        </button>
        <small>{{ page + 1 }}/{{ pages }}</small>
        <button
          class="m-icon"
          aria-label="下一页"
          :disabled="page + 1 >= pages"
          @click="
            follow = false;
            page++;
          "
        >
          <ChevronRight />
        </button>
      </template>
      <button
        class="m-icon"
        :class="{ on: keyboardVisible }"
        aria-label="钢琴键盘"
        :aria-pressed="keyboardVisible"
        @click="keyboardVisible = !keyboardVisible"
      >
        <Piano />
      </button>
      <button class="m-icon" aria-label="缩小" @click="zoomBy(-1)">−</button>
      <button class="m-icon" aria-label="放大" @click="zoomBy(1)">＋</button>
    </div>

    <div class="m-score">
      <ScoreView
        :key="lib.current"
        :score="s"
        :tick="tick"
        :zoom="zoom"
        :follow="follow"
        :focus="solo"
        :mode="tab"
        :only="only"
        :review="tab === '校对'"
        v-model:page="page"
        @pages="pages = $event"
        @error="layoutFailed"
        @select="pick"
      />
      <PianoKeyboard v-if="keyboardVisible" :score="s" />
    </div>

    <div v-if="tab === '校对'" class="m-proof">
      <button :disabled="!undo.length" @click="back()"><Undo2 />撤销</button>
      <button :disabled="!redo.length" @click="back(true)"><Redo2 />重做</button>
      <button @click="newNote"><Plus />音符</button>
      <button @click="openAssign">分配</button>
      <button :class="{ warn: issues.length }" @click="layers.open('issues')">
        <AlertCircle />{{ issues.length }}
      </button>
      <button @click="layers.open('proof')"><Ellipsis /></button>
    </div>

    <div class="m-chips m-voices">
      <button :class="{ on: solo < 0 }" @click="reset">合唱</button>
      <button
        v-for="(v, i) in s.voices"
        :key="i"
        :class="{ on: solo === i }"
        @click="toggleSolo(i)"
      >
        <i class="m-dot" :style="{ background: colors[i % 8] }"></i>{{ v }}
      </button>
      <button @click="layers.open('mix')">混音</button>
    </div>

    <div v-if="time" class="m-transport">
      <div class="m-seekrow">
        <small>{{ clock(time.sec(tick)) }}</small>
        <input
          class="m-seek"
          type="range"
          aria-label="播放进度"
          :max="time.total"
          step=".05"
          :value="time.sec(tick)"
          @input="seek(time.tick(+($event.target as HTMLInputElement).value))"
        />
        <small>{{ clock(time.total) }}</small>
      </div>
      <div class="m-controls">
        <button class="m-chip" @click="layers.open('tempo')">{{ config.speed }}%</button>
        <button class="m-icon" aria-label="上一小节" @click="go(measure - 1)">
          <SkipBack />
        </button>
        <button class="m-play" aria-label="播放或暂停" @click="play">
          <component
            :is="loading ? LoaderCircle : playing ? Pause : Play"
            :class="{ spin: loading }"
          />
        </button>
        <button class="m-icon" aria-label="下一小节" @click="go(measure + 1)">
          <SkipForward />
        </button>
        <button class="m-chip" :class="{ on: loop }" @click="loop = !loop">
          <Repeat2 />{{ loop ? from + "–" + to : "循环" }}
        </button>
      </div>
      <div class="m-measure">第 {{ measure }} / {{ bars }} 小节 ·
        <button @click="layers.open('sections')">{{ player.automatic.value ? '渐进 · '+player.stages[player.stage.value] : '练习段落' }}</button>
      </div>
    </div>

    <Sheet v-if="sheet === 'sections'" title="练习段落" @close="layers.close()">
      <PracticeSections @close="layers.close()" />
    </Sheet>
    <MixSheet v-if="sheet === 'mix'" @close="layers.close()" />
    <TempoSheet v-if="sheet === 'tempo'" @close="layers.close()" />
    <MoreSheet
      v-if="sheet === 'more'"
      v-model:follow="follow"
      v-model:only="only"
      :sheet-mode="sheetMode"
      :staff="tab === '五线谱'"
      @turn="turnSheet"
      @close="layers.close()"
    />
    <ExportSheet v-if="sheet === 'export'" @close="layers.close()" />
    <ShareSheet v-if="sheet === 'share'" @close="layers.close()" />
    <NoteSheet v-if="sheet === 'note' && draft" @close="layers.close()" />
    <AssignSheet v-if="sheet === 'assign'" @close="layers.close()" />
    <IssuesSheet v-if="sheet === 'issues'" @close="layers.close()" />
    <ProofSheet v-if="sheet === 'proof'" @close="layers.close()" />
  </div>
</template>
