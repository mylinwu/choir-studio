import { ref, computed } from "vue";
import { Q, check, type Note } from "../core";
import type { useLibrary } from "../library";
import type { usePlayer } from "../player";

// Proofreading state shared by the desktop and mobile screens: note draft, undo/redo and voice mapping.
export function useEditor(
  lib: ReturnType<typeof useLibrary>,
  player: ReturnType<typeof usePlayer>,
  done: () => void = () => {},
) {
  const { current: measure, solo, seek, go } = player;
  const index = ref(-1),
    draft = ref<Note>(),
    undo = ref<Note[][]>([]),
    redo = ref<Note[][]>([]);
  const bars = computed(() => (lib.score?.bars.length || 1) - 1);
  function editAt(n: Note) {
    index.value = lib.score!.notes.indexOf(n);
    draft.value = { ...n };
    seek(n.t);
  }
  function change(notes: Note[], save = true) {
    const next = { ...lib.score!, notes, revised: true };
    try {
      check(next);
    } catch (e) {
      lib.fail(e, "修改音符校验");
      return;
    }
    if (save) {
      undo.value.push(lib.score!.notes);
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
      b.value.push(lib.score!.notes);
      change(JSON.parse(JSON.stringify(a.value.pop())), false);
    }
  }
  function apply(mode = "") {
    let notes = [...lib.score!.notes];
    if (mode === "remove") {
      const n = notes[index.value];
      if (n.pg != null && n.x != null && n.y != null)
        notes[index.value] = { ...n, m: 0, tie: false };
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
      t: lib.score!.bars[measure.value - 1],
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
      score = lib.score!;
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
    done();
    go(a.start);
  }
  function setMeter(meter: string) {
    const score = lib.score!;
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
    const score = lib.score!,
      a = new Set(score.accompaniment || []);
    if (a.has(i)) a.delete(i);
    else a.add(i);
    if (a.size === score.voices.length)
      return lib.say("请至少保留一条演唱声部");
    lib.edit({ ...score, accompaniment: [...a] });
  }
  return {
    index,
    draft,
    undo,
    redo,
    map,
    editAt,
    change,
    back,
    apply,
    newNote,
    mapRange,
    setMeter,
    toggleBacking,
  };
}
