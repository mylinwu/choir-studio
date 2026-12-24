<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import Staff from "./Staff.vue";
import { bar, colors, name, turnPoint, type Score, type Note } from "./core";
import { writeLog } from "./logging";
const p = defineProps<{
  score: Score;
  tick: number;
  zoom: number;
  follow: boolean;
  focus: number;
  review: boolean;
  mode: string;
  only: number;
}>();
const page = defineModel<number>("page", { required: true });
const emit = defineEmits<{
  select: [n: Note];
  pages: [n: number];
  error: [err: unknown];
}>();
const host = ref<HTMLElement>();
const staff = computed(
  () =>
    p.mode === "五线谱" ||
    (p.review && (!p.score.pages.length || ["Audiveris", "Dolce", "homr"].includes(p.score.engine || ""))),
);
const sheet = computed(() => (p.mode === "音符视图" ? [] : p.score.pages)),
  notes = computed(() => p.score.notes.filter((n) => n.pg === page.value && n.x != null && n.y != null)),
  count = computed(() =>
    staff.value
      ? 1
      : sheet.value.length || Math.ceil((p.score.bars.length - 1) / 8),
  );
const at = computed(() => bar(p.score, p.tick));
const active = (n: Note) =>
  p.tick >= n.t &&
  p.tick < n.t + n.d &&
  !!n.m &&
  (p.focus < 0 || p.focus === n.v);
watch(count, (c) => emit("pages", c), { immediate: true });
const rot = computed(() => p.score.imageRotation || 0);
const currentSrc = computed(() =>
  staff.value ? "" : sheet.value[page.value] || "",
);
const shown = ref("");
const turned = new Map<string, string>();
let turnJob = 0;
async function turnImage(src: string, r: number) {
  const key = r + "|" + src;
  const cached = turned.get(key);
  if (cached) return cached;
  const img = new Image();
  img.src = src;
  await img.decode();
  const swap = r % 180 !== 0;
  const canvas = document.createElement("canvas");
  canvas.width = swap ? img.naturalHeight : img.naturalWidth;
  canvas.height = swap ? img.naturalWidth : img.naturalHeight;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.translate(canvas.width / 2, canvas.height / 2);
  c.rotate((r * Math.PI) / 180);
  c.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  const out = canvas.toDataURL("image/png");
  turned.set(key, out);
  return out;
}
watch(
  [currentSrc, rot],
  async ([src, r]) => {
    const job = ++turnJob;
    if (!src) {
      shown.value = "";
      return;
    }
    if (!r) {
      shown.value = src;
      return;
    }
    shown.value = src;
    try {
      const out = await turnImage(src, r);
      if (job === turnJob) shown.value = out;
    } catch (e) {
      writeLog("warn", "原谱旋转显示", e);
    }
  },
  { immediate: true },
);
const sheetPos = (n: Note) => {
  const pt = turnPoint(n.x ?? 0, n.y ?? 0, rot.value);
  return {
    left: pt.x * 100 + "%",
    top: pt.y * 100 + "%",
    "--color": colors[n.v % 8],
  };
};
watch(
  [at, () => p.follow, () => p.score.title, () => p.mode, rot],
  async () => {
    if (staff.value) {
      page.value = 0;
      return;
    }
    if (!p.follow) return;
    if (!sheet.value.length) {
      page.value = Math.floor((at.value - 1) / 8);
      return;
    }
    const n = p.score.notes.find(
      (n) =>
        n.t >= p.score.bars[at.value - 1] &&
        n.t < p.score.bars[at.value] &&
        n.pg != null,
    );
    page.value = n?.pg ?? Math.min(page.value, count.value - 1);
    await nextTick();
    if (n?.y != null && host.value) {
      const ny = turnPoint(n.x ?? 0.5, n.y, rot.value).y;
      let y = host.value.scrollHeight * ny;
      if (
        y < host.value.scrollTop ||
        y > host.value.scrollTop + host.value.clientHeight * 0.75
      )
        host.value.scrollTop = Math.max(0, y - host.value.clientHeight * 0.2);
    }
  },
  { immediate: true },
);
const rows = computed(() =>
  p.score.bars
    .slice(
      page.value * 8,
      Math.min((page.value + 1) * 8, p.score.bars.length - 1),
    )
    .map((t, i) => ({
      b: page.value * 8 + i + 1,
      t,
      end: p.score.bars[page.value * 8 + i + 1],
    })),
);
</script>
<template>
  <div class="paper" ref="host">
    <Staff
      v-if="staff"
      v-bind="p"
      :only="review ? -1 : only"
      @select="emit('select', $event)"
      @error="emit('error', $event)"
    />
    <div class="page" :style="{ width: zoom + '%' }" v-else-if="sheet.length">
      <img :src="shown" alt="原谱" />
      <button
        v-for="(n, i) in notes"
        :key="i"
        class="headnote"
        :class="{ lit: active(n), review }"
        :style="sheetPos(n)"
        :title="score.voices[n.v] + ' · ' + name(n.m)"
        @click="emit('select', n)"
      ></button>
    </div>
    <div v-else :style="{ width: zoom + '%' }">
      <div class="roll" v-for="r in rows" :class="{ now: r.b === at }">
        <b>{{ r.b }}</b>
        <div v-for="(v, i) in score.voices">
          <small>{{ v }}</small>
          <div class="rail">
            <button
              v-for="n in score.notes.filter(
                (a) => a.v === i && a.t >= r.t && a.t < r.end,
              )"
              @click="emit('select', n)"
              :style="{
                left: (100 * (n.t - r.t)) / (r.end - r.t) + '%',
                width: (100 * n.d) / (r.end - r.t) + '%',
                background: colors[n.v % 8],
                opacity: active(n) ? 1 : n.m ? 0.62 : 0.16,
              }"
            >
              {{ name(n.m) }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
