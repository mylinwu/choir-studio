<script setup lang="ts">
import { onMounted, onBeforeUnmount, watch, ref, nextTick } from "vue";
import { type Score, type Note, colors, Q } from "./core";
import { notation, withPiano } from "./notation";
const p = defineProps<{
  score: Score;
  tick: number;
  zoom: number;
  follow: boolean;
  focus: number;
  only: number;
}>();
const emit = defineEmits<{ select: [n: Note]; error: [reason: unknown] }>();
const el = ref<HTMLDivElement>(),
  busy = ref(true);
let generation = 0,
  timer = 0,
  width = 0;
const targets = new Map<Element, Note>();
let last: Element | undefined;
function light() {
  let first: Element | undefined;
  for (const [g, n] of targets) {
    const lit =
      n.m !== 0 &&
      p.tick >= n.t &&
      p.tick < n.t + n.d &&
      (p.focus < 0 || n.v === p.focus);
    g.classList.toggle("playing", lit);
    if (lit && !first) first = g;
  }
  if (first && first !== last && p.follow) {
    const paper = el.value!.closest(".paper")!,
      r = paper.getBoundingClientRect(),
      x = first.getBoundingClientRect();
    if (x.top < r.top || x.bottom > r.bottom - 40)
      paper.scrollTop += x.top - r.top - r.height * 0.27;
    if (x.left < r.left || x.right > r.right)
      paper.scrollLeft += x.left - r.left - r.width * 0.25;
  }
  last = first;
}
watch(() => [p.tick, p.follow, p.focus], light);
async function draw() {
  const current = ++generation;
  busy.value = true;
  await nextTick();
  const host = el.value;
  if (!host) return;
  const s = p.score;
  try {
    const { OpenSheetMusicDisplay } = await import("opensheetmusicdisplay");
    if (current !== generation) return;
    const box = document.createElement("div");
    host.replaceChildren(box);
    targets.clear();
    const original =
      !!s.xml &&
      !s.revised &&
      !s.sharedStaffVoices &&
      p.only < 0 &&
      !s.xml.includes("<repeat") &&
      !s.issues.some((x) => x.includes("拆分共用谱表"));
    const os = new OpenSheetMusicDisplay(box, {
      backend: "svg",
      autoResize: false,
      drawTitle: false,
      drawComposer: false,
      drawPartNames: true,
      drawSubtitle: false,
      drawCredits: false,
    });
    const data = original
      ? (s.pianoTrack == null ? s.xml! : withPiano(s))
      : notation(s, p.only);
    await os.load(data);
    if (current !== generation) return;
    os.Zoom = p.zoom / 100;
    os.render();
    const measures = os.GraphicSheet.MeasureList;
    const groups = new Map<number, Note[]>();
    for (const n of s.notes) {
      const a = groups.get(n.t) || [];
      a.push(n);
      groups.set(n.t, a);
    }
    for (let i = 0; i < measures.length; i++) {
      for (const [v, m] of measures[i].entries()) {
        if (!m) continue;
        for (const e of m.staffEntries) {
          const t =
            s.bars[i] + Math.round(e.relInMeasureTimestamp.RealValue * 4 * Q);
          const candidates = (groups.get(t) || []).filter((n) =>
            p.only >= 0 ? n.v === p.only : n.v === v,
          );
          for (const ve of e.graphicalVoiceEntries)
            for (const gn of ve.notes) {
              const g = (gn as any).getSVGGElement?.() as
                SVGGElement | undefined;
              // OSMD uses 48 for middle C. Chord layout can reorder its notes.
              const pitch = gn.sourceNote.Pitch;
              const index = s.pianoTrack != null && pitch
                ? candidates.findIndex(n => n.m === pitch.getHalfTone() + 12)
                : 0;
              const n = index < 0 ? undefined : candidates.splice(index, 1)[0];
              if (!g || !n) continue;
              g.style.setProperty("--voice", colors[n.v % 8]);
              g.classList.add("playnote");
              g.onclick = () => emit("select", n);
              targets.set(g, n);
            }
        }
      }
    }
    light();
  } catch (err) {
    if (current === generation) emit("error", err);
  } finally {
    if (current === generation) busy.value = false;
  }
}
const observer = new ResizeObserver(() => {
  const w = el.value?.clientWidth || 0;
  if (w && w !== width) {
    width = w;
    window.clearTimeout(timer);
    timer = window.setTimeout(draw, 160);
  }
});
onMounted(() => {
  width = el.value!.clientWidth;
  observer.observe(el.value!);
  draw();
});
watch(() => [p.score, p.zoom, p.only], draw);
onBeforeUnmount(() => {
  generation++;
  observer.disconnect();
  window.clearTimeout(timer);
  targets.clear();
});
</script>
<template>
  <small v-if="busy">正在排版五线谱…</small>
  <div ref="el" class="xml"></div>
</template>
<style>
.xml svg {
  display: block;
}
.xml .playnote {
  cursor: pointer;
}
.xml .playnote:hover path,
.xml .playnote.playing path {
  fill: var(--voice);
  stroke: var(--voice);
}
.xml .playing {
  filter: drop-shadow(0 0 3px var(--voice));
}
</style>
