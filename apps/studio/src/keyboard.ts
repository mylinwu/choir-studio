import { events, type Score } from "./core";

export type Highlight = "melody" | "backing" | "both";

export function keyboardTimeline(score: Score, shift: number) {
  const notes = events(score);
  const backing = new Set(score.accompaniment);
  let longest = 0;
  let low = 60;
  let high = 71;
  for (const note of notes) {
    note.m += shift;
    if (note.m < 1 || note.m > 127) continue;
    low = Math.min(low, note.m);
    high = Math.max(high, note.m);
    longest = Math.max(longest, note.d);
  }

  // Cover whole octaves so black keys always sit between two white keys.
  const first = Math.floor(low / 12) * 12;
  const last = Math.min(127, Math.floor(high / 12) * 12 + 11);
  const keys = Array.from({ length: last - first + 1 }, (_, i) => first + i);

  function active(tick: number, audible: boolean[], expression: boolean) {
    // Skip notes too early to sustain into this tick, including after a seek.
    let start = 0;
    let end = notes.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      if (notes[mid].t <= tick - longest) start = mid + 1;
      else end = mid;
    }
    const lit = new Map<number, Highlight>();
    for (let i = start; i < notes.length && notes[i].t <= tick; i++) {
      const { t, d, v, m, g } = notes[i];
      if (
        tick >= t + d ||
        !audible[v] ||
        (expression && !g) ||
        m < 1 ||
        m > 127
      )
        continue;
      const role = backing.has(v) ? "backing" : "melody";
      const previous = lit.get(m);
      lit.set(m, previous && previous !== role ? "both" : role);
    }
    return lit;
  }
  return { keys, active };
}
