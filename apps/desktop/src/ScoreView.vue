<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import { bar, colors, name, type Score, type Note } from "./core";
const p = defineProps<{
  score: Score;
  tick: number;
  zoom: number;
  follow: boolean;
  focus: number;
  review: boolean;
}>();
const page = defineModel<number>("page", { required: true });
const emit = defineEmits<{ select: [n: Note]; pages: [n: number] }>();
const host = ref<HTMLElement>(),
  xml = ref<HTMLElement>(),
  fail = ref(false);
const sheet = computed(() => p.score.pages),
  notes = computed(() => p.score.notes.filter((n) => n.pg === page.value)),
  count = computed(
    () => sheet.value.length || Math.ceil((p.score.bars.length - 1) / 8),
  );
const at = computed(() => bar(p.score, p.tick));
const active = (n: Note) =>
  p.tick >= n.t &&
  p.tick < n.t + n.d &&
  !!n.m &&
  (p.focus < 0 || p.focus === n.v);
watch(count, (c) => emit("pages", c), { immediate: true });
watch(
  [at, () => p.follow, () => p.score.title],
  async () => {
    if (!p.follow) return;
    const n = p.score.notes.find(
      (n) =>
        n.t >= p.score.bars[at.value - 1] &&
        n.t < p.score.bars[at.value] &&
        n.pg != null,
    );
    page.value =
      n?.pg ??
      (sheet.value.length
        ? Math.min(page.value, count.value - 1)
        : Math.floor((at.value - 1) / 8));
    await nextTick();
    if (n?.y && host.value) {
      let y = host.value.scrollHeight * n.y;
      if (
        y < host.value.scrollTop ||
        y > host.value.scrollTop + host.value.clientHeight * 0.75
      )
        host.value.scrollTop = Math.max(0, y - host.value.clientHeight * 0.2);
    }
  },
  { immediate: true },
);
watch(
  () => p.score.xml,
  async (value) => {
    if (!value) return;
    await nextTick();
    try {
      const { OpenSheetMusicDisplay } = await import("opensheetmusicdisplay");
      const os = new OpenSheetMusicDisplay(xml.value!, {
        autoResize: false,
        drawTitle: false,
      });
      await os.load(value);
      os.render();
    } catch {
      fail.value = true;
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
    <div class="page" :style="{ width: zoom + '%' }" v-if="sheet.length">
      <img :src="sheet[page]" alt="原谱" />
      <button
        v-for="(n, i) in notes"
        :key="i"
        class="headnote"
        :class="{ lit: active(n), review }"
        :style="{
          left: n.x! * 100 + '%',
          top: n.y! * 100 + '%',
          '--color': colors[n.v % 8],
        }"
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
      <div v-if="score.xml && !fail" ref="xml" class="xml"></div>
    </div>
  </div>
</template>
