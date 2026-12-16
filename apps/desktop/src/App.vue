<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from "vue";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Search,
  Clock3,
  Music2,
  Folder,
  Star,
  Trash2,
  Settings,
  Plus,
  PanelLeft,
  PanelRight,
  ChevronRight,
  ChevronLeft,
  Download,
  Share,
  FileMusic,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat2,
  Volume2,
  VolumeX,
  Check,
  ChevronDown,
  Copy,
  Undo2,
  Redo2,
  X,
  FileUp,
  CheckCircle2,
  LoaderCircle,
  AlertCircle,
  Maximize2,
  Minimize2,
  ArrowLeft,
  SlidersHorizontal,
  Timer as Metronome,
  RotateCcw,
  RotateCw,
  Ellipsis,
  ArrowDownUp,
  FolderInput,
  Pencil,
} from "lucide-vue-next";
import { useLibrary, native } from "./library";
import { usePlayer } from "./player";
import {
  clock,
  Q,
  name,
  colors,
  timeline,
  bar,
  check,
  type Note,
  type Score,
} from "./core";
import { blockers } from "./inference";
import { invoke } from "@tauri-apps/api/core";
import { flushLogs, logFailure, reportError } from "./logging";
const only = ref(-1),
  engineReady = ref(false);
const taps: number[] = [];
function tap() {
  const t = performance.now();
  if (t - (taps.at(-1) || 0) > 3000) taps.length = 0;
  taps.push(t);
  if (taps.length > 8) taps.shift();
  if (taps.length >= 4)
    field.value = String(
      Math.max(
        20,
        Math.min(300, Math.round((60000 * (taps.length - 1)) / (t - taps[0]))),
      ),
    );
  else lib.say("再点击 " + (4 - taps.length) + " 次");
}
function setMeter(e: Event) {
  const score = s.value!,
    meter = (e.target as HTMLSelectElement).value;
  lib.edit({
    ...score,
    meter,
    meters: [
      { t: 0, value: meter },
      ...(score.meters || []).filter((m) => m.t > 0),
    ],
    revised: true,
    issues: score.issues.filter(
      (x) => !x.startsWith("拍号不清") && !x.startsWith("未读到拍号"),
    ),
  });
}
function toggleBacking(i: number) {
  const score = s.value!,
    a = new Set(score.accompaniment || []);
  if (a.has(i)) a.delete(i);
  else a.add(i);
  if (a.size === score.voices.length) return lib.say("请至少保留一条演唱声部");
  lib.edit({ ...score, accompaniment: [...a] });
}
import ScoreView from "./ScoreView.vue";
import { storeToRefs } from "pinia";
const lib = useLibrary(),
  { score: s, items, current, folders, item, issues } = storeToRefs(lib);
const player = usePlayer(lib);
const {
  config,
  playing,
  loading,
  tick,
  solo,
  vol,
  mute,
  loop,
  from,
  to,
  time,
  current: measure,
  play,
  seek,
  stop,
  go,
  reset,
  preset,
  count,
  exportAudio,
} = player;
const pane = ref("我的歌曲"),
  folder = ref(""),
  query = ref(""),
  sort = ref(false),
  selected = ref<string[]>([]);
const left = ref(true),
  right = ref(true),
  zen = ref(false),
  lw = ref(232),
  rw = ref(272),
  zoom = ref(100),
  tab = ref("乐谱"),
  follow = ref(true);
const modal = ref(""),
  field = ref(""),
  target = ref(""),
  drag = ref(false),
  files = ref<HTMLInputElement>(),
  force = ref(false),
  src = ref(true),
  include = ref(true);
const theme = ref(localStorage.theme || "系统"),
  ui = ref(""),
  index = ref(-1),
  draft = ref<Note>(),
  undo = ref<Note[][]>([]),
  redo = ref<Note[][]>([]);
const nav = [
  ["我的歌曲", Music2],
  ["最近使用", Clock3],
  ["我的收藏", Star],
] as const;
const list = computed(() =>
  items.value
    .filter(
      (a) =>
        a.trash === (pane.value === "回收站") &&
        (!folder.value || a.folder === folder.value) &&
        (pane.value !== "我的收藏" || a.fav) &&
        a.title.toLowerCase().includes(query.value.toLowerCase()),
    )
    .sort((a, b) =>
      sort.value ? a.title.localeCompare(b.title) : b.access - a.access,
    ),
);
const recent = computed(() =>
  items.value
    .filter((a) => !a.trash)
    .sort((a, b) => b.access - a.access)
    .slice(0, 3),
);
const title = computed(() => folder.value || pane.value);
const bars = computed(() => (s.value?.bars.length || 1) - 1);
const pages = ref(1),
  page = ref(0);
const sheetMode = computed(
  () =>
    !!s.value?.pages.length &&
    tab.value !== "五线谱" &&
    tab.value !== "音符视图" &&
    !(tab.value === "校对" && s.value?.engine === "Audiveris"),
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
let unlisten: (() => void) | undefined;
function searchLibrary() {
  home();
  nextTick(() => document.querySelector<HTMLInputElement>("#query")?.focus());
}
function home(p = "我的歌曲", f = "") {
  lib.close();
  pane.value = p;
  folder.value = f;
  query.value = "";
  selected.value = [];
  zen.value = false;
}
function show(mode: string, value = "", id = "") {
  modal.value = mode;
  field.value = value;
  target.value = id;
  ui.value = "";
}
const targetItem = computed(() =>
  items.value.find((a) => a.id === target.value),
);
function persist() {
  lib.persist();
}
function submit() {
  const val = field.value.trim();
  if (modal.value === "新建文件夹" && val && !folders.value.includes(val)) {
    folders.value.push(val);
    home("文件夹", val);
  }
  if (modal.value === "命名导出预设" && val) {
    presets.value[val] = JSON.parse(JSON.stringify(preset));
    localStorage.setItem("choir-presets", JSON.stringify(presets.value));
    show("导出练习音频");
    return;
  }
  if (modal.value === "重命名" && val && targetItem.value)
    targetItem.value.title = val;
  if (modal.value === "移动到") {
    for (let it of items.value)
      if (selected.value.includes(it.id)) it.folder = val;
    selected.value = [];
  }
  if (modal.value === "新建声部" && val && s.value) {
    lib.edit({ ...s.value, voices: [...s.value.voices, val] });
    reset();
  }
  if (modal.value === "练习速度" && s.value && +val >= 20 && +val <= 300)
    lib.edit({
      ...s.value,
      tempoSource: "manual",
      issues: s.value.issues.filter(
        (x) => !x.startsWith("未识别速度") && !x.startsWith("未读到数字速度"),
      ),
      tempo: s.value.tempo.map((p, i) => (i ? p : { ...p, b: +val })),
    });
  persist();
  show("");
}
function collapse(which: string, e: PointerEvent) {
  const onmove = (e: PointerEvent) => {
    if (which === "left") lw.value = Math.min(330, Math.max(190, e.clientX));
    else rw.value = Math.min(360, Math.max(245, innerWidth - e.clientX));
  };
  window.addEventListener("pointermove", onmove);
  window.addEventListener(
    "pointerup",
    () => window.removeEventListener("pointermove", onmove),
    { once: true },
  );
}
function editAt(n: Note) {
  index.value = s.value!.notes.indexOf(n);
  draft.value = { ...n };
  seek(n.t);
}
function change(notes: Note[], save = true) {
  const next = { ...s.value!, notes, revised: true };
  try {
    check(next);
  } catch (e) {
    lib.fail(e, "修改音符校验");
    return;
  }
  if (save) {
    undo.value.push(s.value!.notes);
    if (undo.value.length > 40) undo.value.shift();
    redo.value = [];
  }
  lib.edit(next);
  draft.value = undefined;
}
function back(isRedo = false) {
  const a = isRedo ? redo : undo,
    b = isRedo ? undo : redo;
  if (a.value.length) {
    b.value.push(s.value!.notes);
    change(JSON.parse(JSON.stringify(a.value.pop())), false);
  }
}
function apply(mode = "") {
  let notes = [...s.value!.notes];
  if (mode === "remove") {
    const n = notes[index.value];
    if (n.pg != null) notes[index.value] = { ...n, m: 0, tie: false };
    else notes.splice(index.value, 1);
  } else if (index.value === -1 || mode === "add")
    notes.push({ ...draft.value!, pg: undefined, x: undefined, y: undefined });
  else notes[index.value] = { ...draft.value! };
  change(notes);
}
function newNote() {
  draft.value = {
    m: 60,
    d: Q,
    t: s.value!.bars[measure.value - 1],
    v: Math.max(0, solo.value),
    g: 1,
  };
  index.value = -1;
}
const map = ref({
  startBeat: 0,
  endBeat: 0,
  start: 1,
  end: 1,
  source: 0,
  dest: 1,
  op: "同音齐唱",
});
function mapRange() {
  const a = map.value,
    score = s.value!;
  if (
    a.start < 1 ||
    a.start > a.end ||
    a.end > bars.value ||
    a.source === a.dest
  )
    return lib.say("请检查小节范围和声部");
  const l = score.bars[a.start - 1] + Math.round(a.startBeat * Q),
    r =
      a.endBeat > 0
        ? score.bars[a.end - 1] + Math.round(a.endBeat * Q)
        : score.bars[a.end];
  if (
    !Number.isSafeInteger(l) ||
    !Number.isSafeInteger(r) ||
    l >= r ||
    l < score.bars[a.start - 1] ||
    l >= score.bars[a.start] ||
    r > score.bars[a.end]
  )
    return lib.say("请检查小节内的起止拍");
  const inside = (n: Note) => n.t >= l && n.t < r;
  const ns = score.notes.filter((n) => !inside(n) || n.v !== a.dest);
  if (a.op !== "休止")
    for (const n of score.notes.filter((n) => inside(n) && n.v === a.source))
      ns.push({
        ...n,
        v: a.dest,
        m: n.m
          ? n.m + (a.op === "低八度" ? -12 : a.op === "高八度" ? 12 : 0)
          : 0,
      });
  change(ns);
  show("");
  go(a.start);
}
import { loadPhotos, photoBook, type SheetPhoto } from "./photos";
const photos = ref<SheetPhoto[]>([]),
  processing = ref(false);
function clearPhotos() {
  for (const p of photos.value) URL.revokeObjectURL(p.src);
  photos.value = [];
}
function movePhoto(i: number, delta: number) {
  const a = photos.value;
  a.splice(i + delta, 0, ...a.splice(i, 1));
}
async function importPaths(paths: string[]) {
  if (paths.length === 1)
    return lib.importFile(paths[0], folder.value, force.value);
  if (!paths.length || processing.value) return;
  try {
    processing.value = true;
    clearPhotos();
    photos.value = await loadPhotos(paths);
    show("排列乐谱照片");
  } catch (e) {
    lib.fail(e, "读取乐谱照片");
  } finally {
    processing.value = false;
  }
}
async function mergePhotos() {
  if (processing.value) return;
  processing.value = true;
  try {
    const f = await photoBook(photos.value);
    if (modal.value !== "排列乐谱照片") return;
    show("");
    clearPhotos();
    await lib.importFile(f, folder.value, force.value);
  } catch (e) {
    lib.fail(e, "合并乐谱照片");
  } finally {
    processing.value = false;
  }
}
async function choose() {
  show("");
  if (native) {
    try {
      await importPaths(await lib.pick());
    } catch (e) {
      lib.fail(e, "选择导入文件");
    }
  } else files.value?.click();
}
function receive(file?: File) {
  drag.value = false;
  if (file) {
    show("");
    lib.importFile(file, folder.value, force.value);
  }
}
function practice(i: number, mode: string) {
  reset();
  if (mode === "solo") solo.value = i;
  if (mode === "突出") {
    vol.value.fill(20);
    vol.value[i] = 100;
  }
  if (mode === "缺声") mute.value[i] = true;
}
function shortcut(e: KeyboardEvent) {
  if (e.key === "Escape") {
    show("");
    zen.value = false;
    return;
  }
  if (
    (e.target as HTMLElement)?.closest(
      "input,textarea,select,[contenteditable=true]",
    ) ||
    modal.value
  )
    return;
  let k = e.key.toLowerCase(),
    mod = e.metaKey || e.ctrlKey;
  if (mod && k === "o") show("导入乐谱");
  else if (mod && k === "k") {
    home();
    nextTick(() => document.querySelector<HTMLInputElement>("#query")?.focus());
  } else if (mod && k === "\\") left.value = !left.value;
  else if (!s.value) return;
  else if (mod && k === "e" && e.shiftKey) show("导出练习音频");
  else if (mod && k === "z") back(e.shiftKey);
  else if (mod) return;
  else if (k === " ") play();
  else if (k === "arrowright" || k === "arrowleft")
    go(measure.value + (k === "arrowleft" ? -1 : 1));
  else if (k === "a") {
    from.value = measure.value;
    to.value = Math.max(from.value, to.value);
  } else if (k === "b") {
    to.value = measure.value;
    from.value = Math.min(from.value, to.value);
    loop.value = true;
  } else if (k === "0") reset();
  else if (+k >= 1 && +k <= vol.value.length) practice(+k - 1, "solo");
  else return;
  e.preventDefault();
}
function changeTheme() {
  localStorage.theme = theme.value;
  document.documentElement.classList.toggle(
    "dark",
    theme.value === "深色" ||
      (theme.value === "系统" &&
        matchMedia("(prefers-color-scheme: dark)").matches),
  );
}
watch(theme, changeTheme, { immediate: true });
watch(current, () => {
  page.value = 0;
  tab.value = s.value?.pages.length ? "原谱" : "五线谱";
  only.value = -1;
  const stored = localStorage.getItem("score-view-" + current.value);
  if (
    stored &&
    (stored === "五线谱" ||
      stored === "音符视图" ||
      (stored === "原谱" && s.value?.pages.length))
  )
    tab.value = stored;
  draft.value = undefined;
  undo.value = [];
  redo.value = [];
  zoom.value = 100;
  follow.value = true;
  ui.value = "";
  right.value = true;
});
watch(tab, () => {
  page.value = 0;
  if (current.value && tab.value !== "校对")
    localStorage.setItem("score-view-" + current.value, tab.value);
  draft.value = undefined;
  right.value = true;
});
function requestExport() {
  try {
    check(s.value!);
    if (blockers(s.value!).length) return lib.say(blockers(s.value!)[0]);
  } catch (e) {
    lib.fail(e, "导出前校验");
    return;
  }
  if (issues.value.length && !approved.value)
    return lib.say("请先确认校对提示");
  show("");
  exportAudio();
}
const approved = ref(false);
const presets = ref<Record<string, typeof preset>>(
  JSON.parse(localStorage.getItem("choir-presets") || "{}"),
);
function choosePreset(e: Event) {
  const k = (e.target as HTMLSelectElement).value;
  if (k) Object.assign(preset, JSON.parse(JSON.stringify(presets.value[k])));
}
watch(modal, (v) => {
  approved.value = false;
  if (v !== "排列乐谱照片" && !processing.value) clearPhotos();
});
watch(
  () => config.tone,
  (t) => (localStorage.tone = t),
);
config.tone = localStorage.tone || "柔和钢琴";
const media = matchMedia("(prefers-color-scheme: dark)");
onMounted(async () => {
  window.addEventListener("keydown", shortcut);
  media.addEventListener("change", changeTheme);
  try {
    await lib.init();
    if (native) engineReady.value = await invoke<boolean>("get_engine_status");
    if (native)
      unlisten = await getCurrentWebview().onDragDropEvent(({ payload }) => {
        drag.value = payload.type === "over" || payload.type === "enter";
        if (payload.type === "drop" && payload.paths[0]) {
          show("");
          void importPaths(payload.paths);
        }
      });
    const saved = localStorage.getItem("export");
    if (saved) Object.assign(preset, JSON.parse(saved));
  } catch (e) {
    lib.fail(e, "应用初始化");
  }
});
onUnmounted(() => {
  stop();
  unlisten?.();
  window.removeEventListener("keydown", shortcut);
  media.removeEventListener("change", changeTheme);
});
type LogInfo = {
  path: string;
  errors: number;
  warnings: number;
  bytes: number;
};
const logs = ref<LogInfo>();
const logBusy = ref(false);
const logInfoError = ref("");
async function refreshLogs() {
  if (!native) return;
  logInfoError.value = "";
  try {
    await flushLogs();
    logs.value = await invoke<LogInfo>("log_info");
  } catch (e) {
    logInfoError.value = "无法读取日志信息：" + String(e);
    reportError(e, "读取日志信息");
  }
}
async function openLogs() {
  if (logBusy.value) return;
  logBusy.value = true;
  try {
    await flushLogs();
    await invoke("open_log_folder");
    await refreshLogs();
  } catch (e) {
    lib.fail(e, "打开日志文件夹");
  } finally {
    logBusy.value = false;
  }
}
watch(modal, (value) => {
  if (value === "设置") void refreshLogs();
});
function savePreset() {
  localStorage.setItem("export", JSON.stringify(preset));
  lib.say("已保存导出预设");
}
async function share(t: string) {
  try {
    if (t === "mid" && blockers(s.value!).length)
      return lib.say("请先处理严重识谱问题");
    await lib.share(t, include.value);
    show("");
  } catch (e) {
    lib.fail(e, "分享工程");
  }
}
</script>
<template>
  <div
    class="app"
    @dragover.prevent="drag = true"
    @dragleave.self="drag = false"
    @drop.prevent="receive($event.dataTransfer?.files[0])"
    @click="ui = ''"
  >
    <input
      type="file"
      ref="files"
      hidden
      accept=".pdf,.mxl,.xml,.musicxml,.midi,.mid,.choir,.jpg,.jpeg,.png,.bmp,.webp,.tif,.tiff"
      @change="
        receive(files?.files?.[0]);
        files!.value = '';
      "
    />
    <aside v-if="left && !zen" :style="{ width: lw + 'px' }">
      <div class="brand">
        <img src="/logo.png" width="28" /> Choir Studio<button
          title="隐藏侧栏"
          @click="left = false"
        >
          <PanelLeft />
        </button>
      </div>
      <button class="search" @click="searchLibrary">
        <Search />搜索歌曲<kbd>⌘ / Ctrl K</kbd>
      </button>
      <button
        v-for="[label, icon] in nav"
        :key="label"
        :class="{ active: !s && pane === label }"
        @click="home(label)"
      >
        <component :is="icon" />{{ label }}
      </button>
      <div class="cap">
        文件夹<button title="新建文件夹" @click="show('新建文件夹')">
          <Plus />
        </button>
      </div>
      <button
        v-for="f in folders"
        :key="f"
        :class="{ active: f === folder }"
        @click="home('文件夹', f)"
      >
        <Folder /><span>{{ f }}</span>
      </button>
      <button v-if="!folders.length" class="muted" @click="show('新建文件夹')">
        <Plus />新建文件夹
      </button>
      <div class="cap">最近打开</div>
      <button
        v-for="a in recent"
        :key="a.id"
        :class="{ active: current === a.id }"
        @click="lib.load(a.id).catch((e) => lib.fail(e, '打开工程'))"
      >
        <FileMusic /><span>{{ a.title }}</span>
      </button>
      <div class="spacer"></div>
      <button @click="home('回收站')"><Trash2 />回收站</button>
      <button @click="show('设置')"><Settings />设置</button>
      <div class="resize" @pointerdown="collapse('left', $event)"></div>
    </aside>
    <div class="center">
      <header>
        <button v-if="!left && !zen" @click="left = true"><PanelLeft /></button>
        <button v-if="s" @click="home()"><ArrowLeft />我的歌曲</button>
        <template v-if="s"
          ><ChevronRight /><span class="truncate">{{ s.title }}</span></template
        >
        <template v-else><Music2 />{{ title }}</template>
        <div class="spacer"></div>
        <template v-if="s">
          <button
            @click="
              item!.fav = !item!.fav;
              persist();
            "
          >
            <Star :fill="item?.fav ? '#E6B053' : 'none'" />
          </button>
          <button @click="show('分享工程')"><Share />分享</button>
          <button class="primary" @click="show('导出练习音频')">
            <Download />导出
          </button>
          <button title="沉浸练习" @click="zen = !zen">
            <component :is="zen ? Minimize2 : Maximize2" />
          </button>
          <button v-if="!zen" @click="right = !right"><PanelRight /></button>
        </template>
      </header>
      <main v-if="!s" class="home">
        <div class="inner">
          <div class="row">
            <h1>{{ title }}</h1>
            <div class="spacer"></div>
            <button class="primary" @click="show('导入乐谱')">
              <Plus />导入乐谱
            </button>
          </div>
          <template v-if="pane === '我的歌曲' && !query && recent.length">
            <h4><Clock3 />最近打开</h4>
            <div class="recents">
              <button
                v-for="(a, i) in recent"
                class="recent"
                :key="a.id"
                @click="lib.load(a.id).catch((e) => lib.fail(e, '打开工程'))"
              >
                <div class="cover" :class="'cover' + i">
                  <svg viewBox="0 0 320 90" preserveAspectRatio="none">
                    <path
                      v-for="l in 5"
                      :key="l"
                      :d="
                        'M -5 ' +
                        (28 + l * 7) +
                        ' Q 80 ' +
                        (l * 7 - 15) +
                        ' 153 ' +
                        (l * 7 + 20) +
                        ' T 330 ' +
                        (l * 7 + 4)
                      "
                      stroke="currentColor"
                      stroke-width=".8"
                      opacity=".48"
                      fill="none"
                    />
                    <g
                      v-for="(x, j) in [36, 80, 110, 162, 200, 253, 286]"
                      :key="x"
                      :transform="
                        'translate(' +
                        x +
                        ',' +
                        ([41, 24, 33, 46, 47, 53, 34][j] + ((i + j) % 3) * 4) +
                        ')'
                      "
                    >
                      <ellipse
                        rx="6.4"
                        ry="4.1"
                        transform="rotate(-20)"
                        fill="currentColor"
                      />
                      <path
                        d="M 5.6 0 v-24"
                        stroke-width="1.4"
                        stroke="currentColor"
                      />
                    </g>
                  </svg>
                </div>
                <div>
                  <strong>{{ a.title }}</strong><small
                    >{{ a.voices }} 声部　{{ a.key }}　♩ {{ a.time }}</small
                  >
                </div>
              </button>
            </div></template
          >
          <div class="row tabletop">
            <h4>
              {{ pane === "我的歌曲" ? "全部歌曲" : title }}　{{ list.length }}
            </h4>
            <div class="spacer"></div>
            <button v-if="selected.length" @click="show('移动到')">
              <FolderInput />移动 {{ selected.length }} 项
            </button>
            <div class="field">
              <Search /><input
                id="query"
                v-model="query"
                placeholder="搜索曲名"
              />
            </div>
            <button @click="sort = !sort">
              <ArrowDownUp />{{ sort ? "名称" : "最近" }}
            </button>
          </div>
          <div class="grid head">
            <span></span><span>歌曲名称</span><span>声部</span><span>调号</span
            ><span>时长</span><span>校对</span><span></span>
          </div>
          <div
            class="grid song"
            v-for="a in list"
            :key="a.id"
            @dblclick="
              !a.trash && lib.load(a.id).catch((e) => lib.fail(e, '打开工程'))
            "
          >
            <input type="checkbox" v-model="selected" :value="a.id" />
            <button
              :disabled="a.trash"
              @click="lib.load(a.id).catch((e) => lib.fail(e, '打开工程'))"
            >
              <FileMusic /><span>{{ a.title }}</span>
            </button>
            <span>{{ a.voices }} 声部</span><span>{{ a.key || "—" }}</span
            ><span>{{
              a.duration ? clock(a.duration) : "♩ " + a.time.toFixed(0)
            }}</span>
            <span :class="a.review ? 'warn' : 'ok'">{{
              a.review ? "待确认" : "已解析"
            }}</span>
            <div class="row relative">
              <button
                title="收藏"
                @click="
                  a.fav = !a.fav;
                  persist();
                "
              >
                <Star :fill="a.fav ? '#E6B053' : 'none'" />
              </button>
              <button
                v-if="a.trash"
                @click="
                  a.trash = false;
                  persist();
                "
              >
                <RotateCcw />恢复
              </button>
              <button
                v-else
                title="更多"
                @click.stop="ui = ui === a.id ? '' : a.id"
              >
                <Ellipsis />
              </button>
              <div class="menu" v-if="ui === a.id">
                <button @click="show('重命名', a.title, a.id)">
                  <Pencil />重命名
                </button>
                <button
                  @click="
                    selected = [a.id];
                    show('移动到', a.folder);
                  "
                >
                  <FolderInput />移动到
                </button>
                <button
                  @click="
                    lib
                      .load(a.id)
                      .then(() =>
                        lib.add(
                          { ...lib.score!, title: a.title + ' 副本' },
                          a.folder,
                          lib.baseline,
                        ),
                      )
                  "
                >
                  <Copy />复制工程
                </button>
                <button
                  @click="
                    a.trash = true;
                    persist();
                  "
                >
                  <Trash2 />移到回收站
                </button>
              </div>
            </div>
          </div>
          <p v-if="!list.length" class="empty">
            这里还没有歌曲，拖入乐谱或导入示例 .choir 工程
          </p>
          <button
            v-if="pane !== '回收站'"
            class="muted"
            @click="show('导入乐谱')"
          >
            <Plus />添加歌曲
          </button>
        </div>
      </main>
      <template v-else>
        <div class="workspace">
          <div class="sheet">
            <div v-if="!zen" class="sheettitle">
              <h1>{{ s.title }}</h1>
              <div class="meta">
                {{
                  [
                    s.author,
                    s.key,
                    s.meter,
                    s.voices.length -
                      (s.accompaniment?.length || 0) +
                      " 声部" +
                      (s.accompaniment?.length ? " + 伴奏" : ""),
                    bars + " 小节",
                  ]
                    .filter(Boolean)
                    .join("　·　")
                }}
                <button @click="show('练习速度', String(s.tempo[0].b))">
                  {{ s.tempoSource === "inferred" ? "建议 " : "" }}♩
                  {{ s.tempo[0].b }} <Pencil />
                </button>
              </div>
            </div>
            <div class="row toolbox">
              <button
                v-for="t in [
                  ...(s.pages.length ? ['原谱'] : []),
                  '五线谱',
                  '音符视图',
                  '校对',
                ]"
                :key="t"
                :class="{ chosen: tab === t }"
                @click="tab = t"
              >
                {{ t
                }}<small v-if="t === '校对' && issues.length" class="warn">{{
                  issues.length
                }}</small>
              </button>
              <div class="spacer"></div>
              <button @click="zoom = Math.max(60, zoom - 10)">−</button
              >{{ zoom }}%<button @click="zoom = Math.min(250, zoom + 10)">
                ＋
              </button>
              <template v-if="pages > 1"
                ><button
                  :disabled="page === 0"
                  @click="
                    follow = false;
                    page--;
                  "
                >
                  <ChevronLeft />
                </button>
                {{ page + 1 }} / {{ pages }}
                <button
                  :disabled="page + 1 >= pages"
                  @click="
                    follow = false;
                    page++;
                  "
                >
                  <ChevronRight />
                </button> </template
              ><select
                v-if="tab === '五线谱'"
                v-model="only"
                aria-label="显示声部"
              >
                <option :value="-1">全谱</option>
                <option v-for="(v, i) in s.voices" :value="i">
                  {{ v }}
                </option></select
              ><button :class="{ chosen: follow }" @click="follow = !follow">
                跟随
              </button>
              <template v-if="sheetMode">
                <button @click="turnSheet(-90)" title="原谱向左旋转 90°">
                  <RotateCcw />左转
                </button>
                <button @click="turnSheet(90)" title="原谱向右旋转 90°">
                  <RotateCw />右转
                </button>
                <button
                  v-if="s.imageRotation"
                  @click="turnSheet(0)"
                  title="恢复原谱原始方向"
                >
                  {{ s.imageRotation }}° 回正
                </button>
              </template>
            </div>
            <ScoreView
              :key="current"
              :score="s"
              :tick="tick"
              :zoom="zoom"
              :follow="follow"
              :focus="solo"
              :mode="tab"
              :only="only"
              @error="
                (err) => {
                  reportError(err, '五线谱排版');
                  tab = '音符视图';
                  lib.say('五线谱排版失败，已切换音符视图');
                }
              "
              :review="tab === '校对'"
              v-model:page="page"
              @pages="pages = $event"
              @select="(n) => (tab === '校对' ? editAt(n) : seek(n.t))"
            />
          </div>
          <section v-if="right && !zen" :style="{ width: rw + 'px' }">
            <div
              class="resize reverse"
              @pointerdown="collapse('right', $event)"
            ></div>
            <template v-if="tab !== '校对'">
              <div class="row">
                <b>声部</b>
                <div class="spacer"></div>
                <label v-if="s.accompaniment?.length"
                  ><input
                    type="checkbox"
                    v-model="config.keep"
                  />保留伴奏</label
                ><button class="muted" @click="reset"><RotateCcw />重置</button>
              </div>
              <div
                class="channel"
                v-for="(v, i) in s.voices"
                :key="i"
                :style="{ '--track': colors[i % 8] }"
                :class="{ quiet: mute[i] || (solo >= 0 && solo !== i) }"
              >
                <div class="row">
                  <i class="dot"></i><b>{{ v }}</b
                  ><button
                    :class="{ chosen: s.accompaniment?.includes(i) }"
                    @click="toggleBacking(i)"
                    title="切换人声或伴奏"
                  >
                    {{ s.accompaniment?.includes(i) ? "伴奏" : "人声" }}
                  </button>
                  <div class="spacer"></div>
                  <button
                    :class="{ chosen: solo === i }"
                    @click="
                      solo = solo === i ? -1 : i;
                      mute[i] = false;
                    "
                  >
                    独奏
                  </button>
                  <button
                    title="静音"
                    :class="{ chosen: mute[i] }"
                    @click="mute[i] = !mute[i]"
                  >
                    <component :is="mute[i] ? VolumeX : Volume2" />
                  </button>
                </div>
                <div class="row">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    v-model.number="vol[i]"
                  /><small>{{ vol[i] }}%</small>
                </div>
                <div class="row sub">
                  <button @click="practice(i, '突出')">突出该部</button
                  ><button @click="practice(i, '缺声')">缺部练习</button>
                </div>
              </div>
              <label
                >音色<select v-model="config.tone">
                  <option
                    v-for="o in ['柔和钢琴', '清晰钢琴', '持续音', '管风琴']"
                  >
                    {{ o }}
                  </option>
                </select></label
              >
              <label
                >原谱强弱<input type="checkbox" v-model="config.expression"
              /></label>
              <label
                >预备一小节<input type="checkbox" v-model="config.count"
              /></label>
            </template>
            <template v-else>
              <div class="row">
                <b>检查识别结果</b>
                <div class="spacer"></div>
                <button :disabled="!undo.length" @click="back()">
                  <Undo2 /></button
                ><button :disabled="!redo.length" @click="back(true)">
                  <Redo2 />
                </button>
              </div>
              <p class="hint">
                <span class="warn" v-for="msg in blockers(s)">{{ msg }}</span>
                点击音符修改，原稿不变。{{ s.engine }}
              </p>
              <label
                >起始拍号<select :value="s.meter" @change="setMeter">
                  <option
                    v-for="m in [
                      ...new Set([
                        s.meter,
                        '2/4',
                        '3/4',
                        '4/4',
                        '2/2',
                        '6/8',
                        '9/8',
                        '12/8',
                      ]),
                    ]"
                  >
                    {{ m }}
                  </option>
                </select></label
              >
              <p class="hint">修改拍号保留当前小节边界，请核对各拍时值。</p>
              <div class="row">
                <button @click="newNote"><Plus />音符</button
                ><button @click="show('新建声部')"><Plus />声部</button
                ><button
                  @click="
                    map.startBeat = map.endBeat = 0;
                    map.start = measure;
                    map.end = measure;
                    show('分配声部');
                  "
                >
                  分配
                </button>
              </div>
              <details
                v-if="s.notes.some((n) => n.pg == null) && s.pages.length"
              >
                <summary>手工添加的音符</summary>
                <button
                  v-for="n in s.notes.filter((n) => n.pg == null)"
                  @click="editAt(n)"
                >
                  第 {{ bar(s, n.t) }} 小节 · {{ name(n.m) }}
                </button>
              </details>
              <template v-if="draft">
                <h4>{{ name(draft.m) }} · 第 {{ bar(s, draft.t) }} 小节</h4>
                <label
                  >声部<select v-model.number="draft.v">
                    <option v-for="(v, i) in s.voices" :value="i">
                      {{ v }}
                    </option>
                  </select></label
                >
                <label
                  >音高 MIDI<input
                    type="number"
                    v-model.number="draft.m"
                    min="0"
                    max="127"
                /></label>
                <div class="row">
                  <button
                    v-for="n in [-12, -1, 1, 12]"
                    @click="draft.m = Math.min(127, Math.max(0, draft.m + n))"
                  >
                    {{ n > 0 ? "+" : "" }}{{ n }}</button
                  ><button @click="draft.m = 0">休止</button>
                </div>
                <label
                  >开始拍（从 0）<input
                    type="number"
                    :value="draft.t / Q"
                    step=".25"
                    @change="
                      draft.t = Math.round(
                        +($event.target as HTMLInputElement).value * Q,
                      )
                    "
                /></label>
                <label
                  >时值（拍）<input
                    type="number"
                    :value="draft.d / Q"
                    step=".25"
                    @change="
                      draft.d = Math.round(
                        +($event.target as HTMLInputElement).value * Q,
                      )
                    "
                /></label>
                <label
                  >力度<input
                    type="number"
                    v-model.number="draft.g"
                    step=".1"
                    min="0"
                    max="2"
                /></label>
                <label
                  >延音至下一音<input type="checkbox" v-model="draft.tie"
                /></label>
                <div class="row">
                  <button class="primary" @click="apply()">应用</button
                  ><button v-if="index >= 0" @click="apply('add')">
                    作为新音</button
                  ><button v-if="index >= 0" @click="apply('remove')">
                    <Trash2 />
                  </button>
                </div>
              </template>
              <h4>
                {{ issues.length ? "待确认 · " + issues.length : "未检出异常" }}
              </h4>
              <button
                class="issue"
                v-for="a in issues"
                @click="go(+(a.match(/第 (\d+)/)?.[1] || measure))"
              >
                <AlertCircle />{{ a }}
              </button>
              <button v-if="issues.length" @click="show('导出练习音频')">
                确认并导出</button
              ><button @click="change(lib.baseline!.notes)">
                <RotateCcw />恢复原始音符
              </button>
            </template>
          </section>
        </div>
        <footer v-if="time">
          <div class="row transport">
            <button title="上一小节" @click="go(measure - 1)">
              <SkipBack />
            </button>
            <button class="play" title="播放或暂停" @click="play">
              <component
                :is="loading ? LoaderCircle : playing ? Pause : Play"
                :class="{ spin: loading }"
              />
            </button>
            <button title="下一小节" @click="go(measure + 1)">
              <SkipForward />
            </button>
            <small>{{ clock(time.sec(tick)) }}</small><input
              aria-label="播放进度"
              type="range"
              :max="time.total"
              step=".05"
              :value="time.sec(tick)"
              @input="
                seek(time.tick(+($event.target as HTMLInputElement).value))
              "
            />
            <small>{{ clock(time.total) }}</small>
            <button :class="{ chosen: loop }" @click="loop = !loop">
              <Repeat2 />循环
            </button>
          </div>
          <div class="row settings">
            <span>第 {{ measure }} 小节</span>
            <template v-if="loop"
              ><select v-model.number="from" @change="to = Math.max(from, to)">
                <option v-for="i in bars" :value="i">{{ i }}</option></select
              >至<select
                v-model.number="to"
                @change="from = Math.min(from, to)"
              >
                <option v-for="i in bars" :value="i">{{ i }}</option>
              </select></template
            >
            <div class="spacer"></div>
            速度
            <select v-model.number="config.speed">
              <option v-for="i in 21" :value="45 + i * 5">
                {{ 45 + i * 5 }}%
              </option>
            </select>
            移调
            <select v-model.number="config.shift">
              <option v-for="i in 25" :value="i - 13">
                {{ i - 13 || "原调" }}
              </option>
            </select>
            <button
              :class="{ chosen: config.click }"
              @click="config.click = !config.click"
            >
              <Metronome />节拍器
            </button>
          </div>
        </footer>
      </template>
    </div>
    <div v-if="modal" class="veil" @click.self="show('')">
      <div class="modal" role="dialog">
        <div class="row">
          <h2>{{ modal }}</h2>
          <div class="spacer"></div>
          <button @click="show('')"><X /></button>
        </div>
        <template v-if="modal === '排列乐谱照片'">
          <p class="hint">
            从上到下按页码排列。旋转可纠正倒置，合并后使用本地识谱。
          </p>
          <div style="max-height: 45vh; overflow: auto">
            <div
              v-for="(p, i) in photos"
              :key="p.src"
              class="row"
              style="margin-bottom: 12px"
            >
              <img
                :src="p.src"
                :style="{
                  width: '72px',
                  height: '72px',
                  objectFit: 'contain',
                  transform: 'rotate(' + p.rotation + 'deg)',
                }"
              />
              <small style="flex: 1; overflow: hidden; text-overflow: ellipsis"
                >{{ i + 1 }} · {{ p.name }}</small
              >
              <button
                :disabled="i === 0 || processing"
                @click="movePhoto(i, -1)"
              >
                上移
              </button>
              <button
                :disabled="i + 1 === photos.length || processing"
                @click="movePhoto(i, 1)"
              >
                下移
              </button>
              <button :disabled="processing" @click="p.rotation += 90">
                旋转
              </button>
            </div>
          </div>
          <button class="primary" :disabled="processing" @click="mergePhotos">
            {{ processing ? "正在合并" : "合并并识谱" }}
          </button>
        </template>
        <template v-else-if="modal === '导入乐谱'">
          <button class="drop" @click="choose">
            <FileUp />将乐谱拖到这里，或选择文件<small
              >电子 PDF · MusicXML · MXL · MIDI · .choir</small
            >
          </button>
          <label
            >保存到<select v-model="folder">
              <option value="">我的歌曲</option>
              <option v-for="f in folders">{{ f }}</option>
            </select></label
          >
          <label
            >音乐文件拆分共用声部<select v-model="force">
              <option :value="false">自动识别</option>
              <option :value="true">强制拆分</option>
            </select></label
          >
          <p class="hint">
            {{
              native
                ? "可选择 PDF 或图片，多选 JPG、PNG 可以排序后识别为一首歌。"
                : "图片和扫描件请使用完整桌面版。"
            }}
          </p>
          <label v-if="native"
            >强制增强识谱，跳过缓存<input type="checkbox" v-model="lib.enhance"
          /></label>
        </template>
        <template v-else-if="modal === '导出练习音频'">
          <p class="warn" v-for="msg in blockers(s!)">{{ msg }}</p>
          <details v-if="issues.length">
            <summary>查看 {{ issues.length }} 项校对提示</summary>
            <div style="max-height: 150px; overflow: auto">
              <p v-for="msg in issues">{{ msg }}</p>
            </div>
          </details>
          <label v-if="Object.keys(presets).length"
            >选择预设<select @change="choosePreset">
              <option value="">当前配置</option>
              <option v-for="(_, k) in presets">{{ k }}</option>
            </select></label
          >
          <label
            v-for="(group, i) in [
              '完整合唱',
              '独立声部',
              '突出各声部',
              '缺声部练习',
            ]"
            ><span
              ><input type="checkbox" v-model="preset.groups[i]" />　{{
                group
              }}</span
            ><small
              >{{
                i ? s!.voices.length - (s!.accompaniment?.length || 0) : 1
              }}
              个文件</small
            ></label
          >
          <hr />
          <label v-if="s!.accompaniment?.length"
            >附加伴奏版及纯伴奏<input
              type="checkbox"
              v-model="preset.groups[4]" /></label
          ><label
            >音频格式<select v-model="preset.format">
              <option value="mp3">MP3</option>
              <option value="wav">WAV · 16 bit</option>
            </select></label
          >
          <label v-if="preset.format === 'mp3'"
            >比特率<select v-model="preset.bitrate">
              <option v-for="r in [128, 192, 256, 320]" :value="r">
                {{ r }} kbps
              </option>
            </select></label
          >
          <label
            >保留强弱<input type="checkbox" v-model="config.expression"
          /></label>
          <label
            >预备一小节<input type="checkbox" v-model="config.count"
          /></label>
          <p class="hint">
            {{ config.tone }} · {{ config.speed }}% · 移调 {{ config.shift }} ·
            {{ config.click ? "含节拍器" : "无节拍器"
            }}<br />保留所有声部的休止时长，多文件自动压缩为 ZIP。
          </p>
          <label class="warn" v-if="issues.length"
            ><span>已核对 {{ issues.length }} 项提示，按当前版本导出</span
            ><input type="checkbox" v-model="approved"
          /></label>
          <div class="row">
            <button @click="savePreset">设为默认</button
            ><button @click="show('命名导出预设')">存为预设</button>
            <div class="spacer"></div>
            <button
              class="primary"
              :disabled="!count || !!lib.task || !!blockers(s!).length"
              @click="requestExport"
            >
              <Download />导出 {{ count }} 个音频
            </button>
          </div>
        </template>
        <template v-else-if="modal === '分享工程'">
          <label
            >包含原谱及预览<input type="checkbox" v-model="include"
          /></label>
          <p class="hint">
            工程保存声部、速度和修改记录。在另一台电脑上打开 .choir
            即可继续练习。
          </p>
          <div class="row">
            <button @click="share('mid')">导出 MIDI</button
            ><button class="primary" @click="share('choir')">
              保存 .choir 工程
            </button>
          </div>
        </template>
        <template v-else-if="modal === '分配声部'">
          <label
            >起始小节<input type="number" v-model.number="map.start" /></label
          ><label
            >结束小节<input type="number" v-model.number="map.end"
          /></label>
          <label
            >起始偏移（四分音符）<input
              type="number"
              step="0.25"
              min="0"
              v-model.number="map.startBeat"
          /></label>
          <label
            >结束偏移（0 到小节末）<input
              type="number"
              step="0.25"
              min="0"
              v-model.number="map.endBeat"
          /></label>
          <label
            >从<select v-model.number="map.source">
              <option v-for="(v, i) in s!.voices" :value="i">{{ v }}</option>
            </select></label
          >
          <label
            >分配给<select v-model.number="map.dest">
              <option v-for="(v, i) in s!.voices" :value="i">{{ v }}</option>
            </select></label
          >
          <label
            >演唱方式<select v-model="map.op">
              <option v-for="o in ['同音齐唱', '低八度', '高八度', '休止']">
                {{ o }}
              </option>
            </select></label
          >
          <p class="hint">替换目标声部在该区间内起奏的音符，可撤销。</p>
          <button class="primary" @click="mapRange">应用到选中小节</button>
        </template>
        <template v-else-if="modal === '设置'">
          <label
            >外观<select v-model="theme">
              <option v-for="t in ['系统', '浅色', '深色']">{{ t }}</option>
            </select></label
          >
          <label
            >默认音色<select v-model="config.tone">
              <option v-for="t in ['柔和钢琴', '清晰钢琴', '持续音', '管风琴']">
                {{ t }}
              </option>
            </select></label
          >
          <label v-if="native"
            >{{
              engineReady ? "本地识谱 · Audiveris 5.11" : "未找到本地识谱组件"
            }}<button @click="lib.clearCache">清理识谱缓存</button></label
          >
          <div class="log-settings">
            <div class="row">
              <span>故障诊断日志</span>
              <div class="spacer"></div>
              <button :disabled="!native || logBusy" @click="openLogs">
                <Folder :size="16" />{{ logBusy ? "正在打开…" : "打开日志文件夹" }}
              </button>
            </div>
            <p v-if="logs" class="hint log-path">{{ logs.path }}</p>
            <p v-if="logs" class="hint">
              保留日志中：{{ logs.errors }} 条错误 · {{ logs.warnings }} 条警告
              · {{ (logs.bytes / 1024).toFixed(1) }} KB
              <button class="log-refresh" @click="refreshLogs">刷新统计</button>
            </p>
            <p class="hint">
              {{
                native
                  ? "自动记录运行异常，最多保留约 12 MB。遇到问题后，请将此文件夹压缩发给开发者，并说明操作步骤和发生时间。"
                  : "请在桌面版中打开本地日志文件夹。"
              }}
            </p>
            <p class="hint">
              日志仅保存在本机，不会自动上传；可能包含文件路径和错误详情，发送前可检查内容。
            </p>
            <p
              v-if="logFailure || logInfoError"
              class="hint log-error"
              role="alert"
            >
              {{ logFailure || logInfoError }}
            </p>
          </div>
          <p class="hint">
            Choir Studio 0.2.0 · 本地离线版<br />空格播放 · 方向键切换小节 · A /
            B 循环<br />1–4 独奏 · 0 恢复合唱
          </p>
          <p class="hint">
            Salamander Grand Piano © Alexander Holm · CC BY 3.0<br />MuPDF ©
            Artifex Software · AGPL-3.0
          </p>
        </template>
        <form v-else @submit.prevent="submit">
          <button type="button" v-if="modal === '练习速度'" @click="tap">
            跟拍测速 · 连续点击至少四次
          </button>
          <select v-if="modal === '移动到'" v-model="field">
            <option value="">我的歌曲</option>
            <option v-for="f in folders">{{ f }}</option>
          </select>
          <input
            v-else
            v-model="field"
            required
            :type="modal === '练习速度' ? 'number' : 'text'"
            :min="20"
            :max="300"
            placeholder="输入名称"
          />
          <button class="primary">确定</button>
        </form>
      </div>
    </div>
    <div class="drag" v-if="drag">松开文件，导入乐谱</div>
    <div class="job" v-if="lib.task">
      <div class="row">
        <LoaderCircle class="spin" />{{ lib.task }}
        <div class="spacer"></div>
        {{ lib.elapsed.toFixed(1) }} 秒<button @click="lib.cancel">
          <X />
        </button>
      </div>
      <progress :value="lib.progress || undefined" max="1" />
    </div>
    <div v-if="lib.message" class="toast" @click="lib.message = ''">
      {{ lib.message }}
    </div>
  </div>
</template>
