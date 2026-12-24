import { Q, type Note, type Score, type PianoStyle } from "./core";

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
    const seventh = (tonic + scale[(degree + 6) % 7]) % 12;
    return { degree, tones, seventh };
  });
}

type PhraseBar = { start: number; end: number; weights: number[] };

type Chord = ReturnType<typeof palette>[number];

function match(chord: Chord, weights: number[]) {
  return chord.tones.reduce((sum, pitch) => sum + weights[pitch], 0);
}

function soundingBars(score: Score, melody: Note[], chords: Chord[]) {
  const bars: PhraseBar[] = [];
  let first = 0;
  let meterIndex = 0;
  const meters = score.meters ?? [];
  for (let i = 1; i < score.bars.length; i++) {
    const start = score.bars[i - 1],
      end = score.bars[i];
    while (first < melody.length && melody[first].t + melody[first].d <= start)
      first++;
    function segment(left: number, right: number): PhraseBar {
      const weights = Array<number>(12).fill(0);
      for (let j = first; j < melody.length && melody[j].t < right; j++) {
        const n = melody[j];
        const duration = Math.min(right, n.t + n.d) - Math.max(left, n.t);
        if (duration > 0)
          weights[n.m % 12] +=
            (duration * (n.t <= left ? 1.5 : 1)) / (right - left);
      }
      return { start: left, end: right, weights };
    }
    const bar = segment(start, end);
    if (!bar.weights.some(Boolean)) continue;
    // Split only on a secondary strong beat when one chord would miss
    // substantial melody tones. Keep the final sounding bar for the cadence.

    while (meters[meterIndex + 1]?.t <= bar.start) meterIndex++;
    const [beats, unit] = (meters[meterIndex]?.value || score.meter)
      .split("/")
      .map(Number);
    const middle = (bar.start + bar.end) / 2;
    if (
      end <= melody.at(-1)!.t &&
      [2, 4, 6, 12].includes(beats) &&
      bar.end - bar.start === (beats * 4 * Q) / unit
    ) {
      const left = segment(bar.start, middle);
      const right = segment(middle, bar.end);
      const coverage = (part: PhraseBar) =>
        Math.max(...chords.map((c) => match(c, part.weights)));
      const shared = Math.max(
        ...chords.map((c) => match(c, left.weights) + match(c, right.weights)),
      );
      if (coverage(left) + coverage(right) - shared > 0.55) {
        bars.push(left, right);
        continue;
      }
    }
    bars.push(bar);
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

export function arrangePiano(score: Score, style: PianoStyle) {
  const original = score.notes.filter((n) => n.v !== score.pianoTrack);
  const melody = original.filter((n) => n.m).sort((a, b) => a.t - b.t);
  if (
    !melody.length ||
    melody.some((n, i) => i && melody[i - 1].t + melody[i - 1].d > n.t)
  )
    return;
  const chords = palette(score, melody.at(-1)!.m % 12);
  const bars = soundingBars(score, melody, chords);
  const notes: Note[] = [];
  let previous = -1;
  let meterIndex = 0;
  const meters = score.meters ?? [];
  for (const [i, bar] of bars.entries()) {
    const last = i === bars.length - 1;
    const prior = bars[i - 1]?.end === bar.start ? previous : -1;
    const next = bars[i + 1];
    const nextFits =
      next?.start === bar.end
        ? chords.map(
            (c) =>
              match(c, next.weights) +
              (i === bars.length - 2 && !c.degree ? 0.5 : 0),
          )
        : [];
    function fit(chord: Chord) {
      const { degree } = chord;

      const cadence = degree === 0 ? (last ? 0.5 : i === 0 ? 0.12 : 0) : 0;
      const transition = prior >= 0 ? progression(prior, degree) : 0;
      const lead = nextFits.length
        ? Math.max(
            ...nextFits.map(
              (value, j) => value + progression(degree, chords[j].degree),
            ),
          )
        : 0;
      return (
        match(chord, bar.weights) +
        0.45 * lead +
        cadence +
        transition +
        (degree === 0 ? 0.06 : 0)
      );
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
    const length = bar.end - bar.start;
    const closing = last && bars.length > 1;
    const subdivision = compound ? pulse / 3 : pulse / 2;
    const lowFifth = 35 + ((chord.tones[2] + 1) % 12);
    const broken = [
      bass,
      block[2],
      block[1],
      block[0],
      lowFifth,
      block[2],
      block[0],
      block[1],
    ];
    const fifth = bass + ((chord.tones[2] - chord.tones[0] + 12) % 12);
    const tenth = bass + 12 + ((chord.tones[1] - chord.tones[0] + 12) % 12);
    const [high, middle] = block.filter(
      (pitch) => pitch % 12 !== chord.tones[0],
    );
    const patterns = {
      arpeggio: broken,
      alberti: [bass, high, middle, high],
      wide: [
        bass,
        fifth,
        tenth,
        fifth + 12,
        bass + 12,
        tenth,
        fifth,
        bass + 12,
      ],
      triplet: [bass, block[1], block[0], lowFifth, block[2], block[1]],
      wave: [
        bass,
        block[2],
        block[1],
        block[0],
        block[2] + 12,
        block[0],
        block[1],
        block[2],
      ],
    };
    const seventh = [48 + chord.seventh, ...block].sort((a, b) => b - a);
    function play(t: number, duration: number, pitches: number[]) {
      const d = Math.min(duration, bar.end - t);
      for (const m of pitches)
        notes.push({
          t,
          d,
          m,
          v: 1,
          g:
            (m < 48 ? 0.8 : 0.6) *
            (t === bar.start ? 1.08 : (t - bar.start) % pulse ? 0.82 : 1),
        });
    }
    if (style === "ballad" || closing) {
      play(bar.start, length, [...block, bass]);
    } else if (style !== "classic" && style !== "jazz") {
      const pattern = patterns[style] ?? broken;
      const interval = style === "triplet" ? pulse / 3 : subdivision;
      for (let step = 0; step * interval < length; step++) {
        play(bar.start + step * interval, interval, [
          pattern[step % pattern.length],
        ]);
        if (notes.length + original.length > 200000) return;
      }
    } else {
      for (let beat = 0; beat * pulse < length; beat++) {
        const t = bar.start + beat * pulse;
        const low = beat % 2 ? lowFifth : bass;
        if (style === "jazz") {
          // A short bass attack followed by an offbeat seventh chord.
          const offbeat = pulse - subdivision;
          play(t, offbeat, [low]);
          if (t + offbeat < bar.end) play(t + offbeat, subdivision, seventh);
        } else if (length <= pulse) play(t, length, [...block, bass]);
        else if (beat === 0) play(t, pulse, [bass]);
        else if (beats === 4 && beat === 2) play(t, pulse, [lowFifth]);
        else play(t, pulse, block);
        if (notes.length + original.length > 200000) return;
      }
    }
    if (notes.length + original.length > 200000) return;
  }
  if (notes.length) return original.concat(notes);
}

export function addPiano(score: Score) {
  if (score.voices.length !== 1 || score.accompaniment?.length) return;
  const notes = arrangePiano(score, "classic");
  if (!notes) return;
  score.voices.push("钢琴和弦伴奏");
  score.accompaniment = [1];
  score.pianoTrack = 1;
  score.pianoStyle = "classic";
  score.notes = notes;
}
