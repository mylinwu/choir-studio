import { Q, type Note, type Score } from "./core";

export const signatureKeys = [
  "C♭",
  "G♭",
  "D♭",
  "A♭",
  "E♭",
  "B♭",
  "F",
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "F♯",
  "C♯",
];

// The signature names the relative major. Jianpu often ends on 6 in minor.
function palette(score: Score, final: number) {
  const fifths = signatureKeys.indexOf(score.key);
  const major = fifths < 0 ? final : (7 * (fifths - 7) + 60) % 12;
  const mode = score.xml?.match(/<mode>(major|minor)<\/mode>/)?.[1];
  const minor = mode === "minor" || (!mode && final === (major + 9) % 12);
  const tonic = minor ? major + 9 : major;
  const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return [0, 3, 4, 5, 1, 2].map((degree) => {
    const tones = [0, 2, 4].map(
      (offset) => (tonic + scale[(degree + offset) % 7]) % 12,
    );
    if (minor && degree === 4) tones[1] = (tonic + 11) % 12;
    return { degree, tones };
  });
}

type PhraseBar = { start: number; end: number; weights: number[] };

function soundingBars(score: Score, melody: Note[]) {
  const bars: PhraseBar[] = [];
  let first = 0;
  for (let i = 1; i < score.bars.length; i++) {
    const start = score.bars[i - 1],
      end = score.bars[i];
    while (first < melody.length && melody[first].t + melody[first].d <= start)
      first++;
    const weights = Array<number>(12).fill(0);
    for (let j = first; j < melody.length && melody[j].t < end; j++) {
      const n = melody[j];
      const duration = Math.min(end, n.t + n.d) - Math.max(start, n.t);
      weights[n.m % 12] +=
        (duration * (n.t <= start ? 1.5 : 1)) / (end - start);
    }
    if (weights.some(Boolean)) bars.push({ start, end, weights });
  }
  return bars;
}

// Reward common functional progressions (IV/ii → V → I), but let sustained
// melody tones outweigh the preference for a particular cadence.
function progression(from: number, to: number) {
  if (from === 4 && to === 0) return 0.28;
  if ((from === 3 || from === 1) && to === 4) return 0.2;
  if (from === to) return -0.08;
  return 0;
}

export function addPiano(score: Score) {
  if (score.voices.length !== 1 || score.accompaniment?.length) return;
  const melody = score.notes.filter((n) => n.m).sort((a, b) => a.t - b.t);
  if (
    !melody.length ||
    melody.some((n, i) => i && melody[i - 1].t + melody[i - 1].d > n.t)
  )
    return;
  const chords = palette(score, melody.at(-1)!.m % 12);
  const bars = soundingBars(score, melody);
  const notes: Note[] = [];
  let previous = -1;
  let meterIndex = 0;
  const meters = score.meters ?? [];
  for (const [i, bar] of bars.entries()) {
    const last = i === bars.length - 1;
    const prior = bars[i - 1]?.end === bar.start ? previous : -1;
    function fit(chord: (typeof chords)[number]) {
      const { degree, tones } = chord;
      const match = tones.reduce((sum, pitch) => sum + bar.weights[pitch], 0);
      const cadence = degree === 0 && last ? 0.5 : 0;
      const transition = prior >= 0 ? progression(prior, degree) : 0;
      return match + cadence + transition + (degree === 0 ? 0.06 : 0);
    }
    const chord = chords.reduce((best, c) => (fit(c) > fit(best) ? c : best));
    previous = chord.degree;
    const bass = 35 + ((chord.tones[0] + 1) % 12);
    // Close inversions keep common notes in place under the singing voice.
    const block = chord.tones.map((tone) => 48 + tone).sort((a, b) => b - a);
    while (meters[meterIndex + 1]?.t <= bar.start) meterIndex++;
    const [beats, unit] = (meters[meterIndex]?.value || score.meter)
      .split("/")
      .map(Number);
    const compound = unit === 8 && beats >= 6 && beats % 3 === 0;
    const pulse = ((4 * Q) / unit) * (compound ? 3 : 1);
    const sustain = last || bar.end - bar.start <= pulse;
    for (let t = bar.start; t < bar.end; t += pulse) {
      const beat = (t - bar.start) / pulse;
      const pitches = sustain
        ? [...block, bass]
        : beat === 0
          ? [bass]
          : beats === 4 && beat === 2
            ? [35 + ((chord.tones[2] + 1) % 12)]
            : block;
      const d = sustain ? bar.end - t : Math.min(pulse, bar.end - t);
      for (const m of pitches)
        notes.push({ t, d, m, v: 1, g: m === bass ? 0.8 : 0.6 });
      if (notes.length + score.notes.length > 200000) return;
      if (sustain) break;
    }
  }
  if (!notes.length) return;
  score.voices.push("钢琴和弦伴奏");
  score.accompaniment = [1];
  score.pianoTrack = 1;
  score.notes = score.notes.concat(notes);
}
