<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Check,
  Camera,
  Copy,
  FileMusic,
  FileUp,
  Folder,
  FolderInput,
  Image,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Star,
  Trash2,
  Ellipsis,
} from "lucide-vue-next";
import { useLibrary } from "../library";
import { clock } from "../core";
import { pickMobileScoreImage, platform } from "../platform";
import { layersKey, need } from "./context";
import Sheet from "./Sheet.vue";

const lib = useLibrary();
const layers = need(layersKey);
const filter = ref("全部");
const query = ref("");
const target = ref("");
const prompt = ref({ mode: "", value: "" });
const file = ref<HTMLInputElement>();
const pickingImage = ref(false);
const folder = computed(() =>
  filter.value.startsWith("folder:") ? filter.value.slice(7) : "",
);
const list = computed(() =>
  lib.items
    .filter(
      (a) =>
        a.trash === (filter.value === "回收站") &&
        (!folder.value || a.folder === folder.value) &&
        (filter.value !== "收藏" || a.fav) &&
        a.title.toLowerCase().includes(query.value.trim().toLowerCase()),
    )
    .sort((a, b) => b.access - a.access),
);
const song = computed(() => lib.items.find((a) => a.id === target.value));
const open = (id: string) =>
  lib.load(id).catch((e) => lib.fail(e, "打开工程"));
function more(id: string) {
  target.value = id;
  layers.open("song");
}
function toggleFav(a: { fav: boolean }) {
  a.fav = !a.fav;
  lib.persist();
}
function ask(mode: string, value = "") {
  prompt.value = { mode, value };
  layers.open("prompt");
}
async function submit() {
  const value = prompt.value.value.trim();
  if (!value) return;
  if (prompt.value.mode === "新建文件夹" && !lib.folders.includes(value)) {
    lib.folders.push(value);
    filter.value = "folder:" + value;
  }
  if (prompt.value.mode === "重命名" && song.value) song.value.title = value;
  lib.persist();
  await layers.close();
}
async function moveTo(name: string) {
  if (song.value) song.value.folder = name;
  lib.persist();
  await layers.close();
}
async function trash(value: boolean) {
  if (song.value) song.value.trash = value;
  lib.persist();
  await layers.close();
}
async function copy() {
  const a = song.value;
  if (!a) return;
  await layers.close();
  lib
    .load(a.id)
    .then(() =>
      lib.add({ ...lib.score!, title: a.title + " 副本" }, a.folder, lib.baseline),
    )
    .catch((e) => lib.fail(e, "复制工程"));
}
async function picked(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const chosen = input.files?.[0];
  input.value = "";
  if (!chosen) return;
  await layers.close();
  void lib.importFile(chosen, folder.value);
}
async function chooseImage(camera: boolean) {
  if (pickingImage.value) return;
  pickingImage.value = true;
  try {
    const selected = await pickMobileScoreImage(camera);
    if (selected) {
      await layers.close();
      void lib.importFile(selected, folder.value);
    }
  } catch (e) {
    lib.fail(e, "读取谱面照片");
  } finally {
    pickingImage.value = false;
  }
}
</script>
<template>
  <div class="m-screen">
    <div class="m-top">
      <img src="/logo.png" width="28" height="28" alt="" />
      <h1 class="m-grow">Choir Studio</h1>
      <button class="m-icon" aria-label="设置" @click="layers.open('settings')">
        <Settings />
      </button>
    </div>
    <div class="m-search">
      <Search />
      <input v-model="query" type="search" placeholder="搜索曲名" />
    </div>
    <div class="m-chips" role="tablist">
      <button
        v-for="f in ['全部', '收藏']"
        :key="f"
        :class="{ on: filter === f }"
        @click="filter = f"
      >
        {{ f }}
      </button>
      <button
        v-for="f in lib.folders"
        :key="f"
        :class="{ on: filter === 'folder:' + f }"
        @click="filter = 'folder:' + f"
      >
        <Folder />{{ f }}
      </button>
      <button :class="{ on: filter === '回收站' }" @click="filter = '回收站'">
        <Trash2 />回收站
      </button>
      <button aria-label="新建文件夹" @click="ask('新建文件夹')"><Plus /></button>
    </div>
    <div class="m-list">
      <div v-for="a in list" :key="a.id" class="m-song">
        <button class="m-song-main" :disabled="a.trash" @click="open(a.id)">
          <span class="m-cover"><FileMusic /></span>
          <span class="m-song-text">
            <strong>{{ a.title }}</strong>
            <small>
              {{ a.voices }} 声部 · {{ a.key || "—" }} ·
              {{ a.duration ? clock(a.duration) : "♩ " + a.time.toFixed(0) }}
              <b v-if="a.review" class="warn">· 待确认</b>
            </small>
          </span>
        </button>
        <button
          v-if="!a.trash"
          class="m-icon"
          aria-label="收藏"
          @click="toggleFav(a)"
        >
          <Star :fill="a.fav ? '#E6B053' : 'none'" />
        </button>
        <button class="m-icon" aria-label="更多" @click="more(a.id)">
          <Ellipsis />
        </button>
      </div>
      <p v-if="!list.length" class="m-empty">
        {{
          filter === "回收站"
            ? "回收站是空的"
            : query
              ? "没有找到匹配的歌曲"
              : "还没有歌曲。点击右下角的「＋」导入乐谱，或导入指挥分享的 .choir 工程。"
        }}
      </p>
    </div>
    <button
      v-if="filter !== '回收站'"
      class="m-fab"
      aria-label="导入乐谱"
      @click="layers.open('import')"
    >
      <Plus />导入
    </button>
    <!-- 不设 accept：Android 文档选择器按 MIME 过滤，.choir / .mxl 没有标准 MIME，会被置灰。格式由导入逻辑校验。 -->
    <input
      ref="file"
      type="file"
      hidden
      @change="picked"
    />
    <Sheet v-if="layers.sheet.value === 'import'" title="导入乐谱" @close="layers.close()">
      <template v-if="platform.imageOmr">
        <label class="m-field">
          <span>图片和 PDF 谱种</span>
          <select v-model="lib.scanMode">
            <option value="auto">自动识别</option>
            <option value="jianpu">简谱</option>
            <option value="staff">五线谱</option>
          </select>
        </label>
        <button class="m-item" :disabled="pickingImage" @click="chooseImage(true)"><Camera />拍照识谱</button>
        <button class="m-item" :disabled="pickingImage" @click="chooseImage(false)"><Image />从相册选图</button>
        <p class="m-hint">简谱和五线谱均可离线识别。拍照请让整页入镜，扫描 PDF 每次最多 12 页，超过 16 MB 的原文件不会保存在工程中。</p>
      </template>
      <p class="m-hint">
        文件导入支持 MusicXML / MXL、MIDI、{{ platform.imageOmr ? "PDF" : "电子版 PDF" }} 和 .choir 工程。
      </p>
      <p v-if="!platform.imageOmr" class="m-note">
        照片和扫描件需要在电脑版识谱。请在电脑版 Choir Studio 中导入并校对，再通过「分享」保存
        .choir 工程，发送到手机后在这里导入。
      </p>
      <template #footer>
        <button class="m-primary" @click="file?.click()">
          <FileUp />选择文件
        </button>
      </template>
    </Sheet>

    <Sheet
      v-if="layers.sheet.value === 'song' && song"
      :title="song.title"
      @close="layers.close()"
    >
      <template v-if="!song.trash">
        <button class="m-item" @click="ask('重命名', song.title)">
          <Pencil />重命名
        </button>
        <button class="m-item" @click="layers.open('move')">
          <FolderInput />移动到文件夹
        </button>
        <button class="m-item" @click="copy"><Copy />复制工程</button>
        <button class="m-item" @click="trash(true)"><Trash2 />移到回收站</button>
      </template>
      <button v-else class="m-item" @click="trash(false)">
        <RotateCcw />恢复
      </button>
    </Sheet>

    <Sheet v-if="layers.sheet.value === 'move'" title="移动到" @close="layers.close()">
      <button class="m-item" @click="moveTo('')">
        <Check v-if="song?.folder === ''" /><span v-else class="m-gap"></span>我的歌曲
      </button>
      <button v-for="f in lib.folders" :key="f" class="m-item" @click="moveTo(f)">
        <Check v-if="song?.folder === f" /><span v-else class="m-gap"></span>{{ f }}
      </button>
    </Sheet>

    <Sheet v-if="layers.sheet.value === 'prompt'" :title="prompt.mode" @close="layers.close()">
      <form class="m-form" @submit.prevent="submit">
        <input v-model="prompt.value" type="text" required placeholder="输入名称" autofocus />
        <button class="m-primary">确定</button>
      </form>
    </Sheet>
  </div>
</template>
