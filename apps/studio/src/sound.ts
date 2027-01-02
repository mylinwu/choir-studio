import { Q, events, timeline, type Score } from "./core";
export type Settings = {
  speed: number;
  shift: number;
  tone: string;
  trackTones?: string[];
  expression: boolean;
  pianoReverb?: number;
  naturalPiano?: boolean;
  count: boolean;
  click: boolean;
};
export const R = 44100;
export const tones = [
  "柔和钢琴", "清晰钢琴", "持续音", "管风琴", "长笛", "短笛", "双簧管",
  "单簧管", "巴松", "萨克斯", "小号", "长号", "圆号", "大号",
  "小提琴", "中提琴", "大提琴", "低音提琴", "弦乐合奏",
] as const;

// Compact harmonic models keep offline playback and export identical without additional sample banks.
const instruments: Record<string, { harmonics: number[]; attack: number; release: number }> = {
  长笛: { harmonics: [1, .12, .04], attack: 1600, release: 8500 },
  短笛: { harmonics: [1, .2, .08], attack: 950, release: 6500 },
  双簧管: { harmonics: [1, .78, .55, .38, .24, .14], attack: 1400, release: 7500 },
  单簧管: { harmonics: [1, .04, .68, .03, .38, .02, .2], attack: 1600, release: 8500 },
  巴松: { harmonics: [1, .7, .48, .3, .16], attack: 2200, release: 8500 },
  萨克斯: { harmonics: [1, .76, .48, .26, .13], attack: 1100, release: 8200 },
  小号: { harmonics: [1, .85, .64, .4, .25, .12], attack: 900, release: 7000 },
  长号: { harmonics: [1, .65, .46, .29, .14], attack: 1700, release: 8500 },
  圆号: { harmonics: [1, .42, .24, .12, .05], attack: 2700, release: 10000 },
  大号: { harmonics: [1, .58, .34, .17, .08], attack: 2200, release: 9500 },
  小提琴: { harmonics: [1, .74, .57, .4, .29, .18, .11], attack: 2600, release: 11500 },
  中提琴: { harmonics: [1, .65, .44, .29, .17, .09], attack: 3200, release: 12500 },
  大提琴: { harmonics: [1, .56, .39, .22, .13], attack: 3600, release: 14000 },
  低音提琴: { harmonics: [1, .43, .26, .14, .07], attack: 4200, release: 15000 },
  弦乐合奏: { harmonics: [1, .59, .38, .23, .13], attack: 4900, release: 16000 },
};

// Parallel damped reflections followed by two all-pass diffusers. Work in
// place so playback and offline export share the same short delay buffers.
function pianoRoom(samples: Float32Array, amount: number) {
  if (!amount) return;
  const mix = Math.min(100, Math.max(0, amount)) / 100;
  const delays = [1117, 1277, 1429, 1559, 1613, 1789].map(
    (size) => new Float32Array(size),
  );
  const damped = new Float32Array(delays.length);
  const diffusers = [557, 397].map((size) => new Float32Array(size));
  for (let i = 0; i < samples.length; i++) {
    const dry = samples[i];
    let wet = 0;
    for (let j = 0; j < delays.length; j++) {
      const line = delays[j];
      const pos = i % line.length;
      damped[j] += 0.56 * (line[pos] - damped[j]);
      line[pos] = dry + 0.79 * damped[j];
      wet += damped[j];
    }
    wet /= delays.length;
    for (const line of diffusers) {
      const pos = i % line.length;
      const out = line[pos] - 0.5 * wet;
      line[pos] = wet + 0.5 * out;
      wet = out;
    }
    const fade = Math.min(1, (samples.length - i) / (0.1 * R));
    samples[i] = dry + wet * mix * fade;
  }
}

// Rebase a bar range before synthesis so even a short excerpt of a long song fits.
export function excerpt(s: Score, from: number, to: number): Score {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 1 ||
    to < from ||
    to >= s.bars.length
  )
    throw Error("请检查导出小节范围");
  const start = s.bars[from - 1],
    end = s.bars[to];
  const inside = (p: { t: number }) => p.t > start && p.t < end;
  const meter = s.meters?.findLast((p) => p.t <= start)?.value ?? s.meter;
  const notes = events(s)
    .filter((n) => n.t < end && n.t + n.d > start)
    .map((n) => {
      const onset = Math.max(start, n.t);
      return {
        ...n,
        t: onset - start,
        d: Math.min(end, n.t + n.d) - onset,
        tie: false,
      };
    });
  return {
    ...s,
    notes,
    meter,
    sections: undefined,
    bars: s.bars.slice(from - 1, to + 1).map((t) => t - start),
    tempo: [
      { t: 0, b: s.tempo.findLast((p) => p.t <= start)!.b },
      ...s.tempo.filter(inside).map((p) => ({ ...p, t: p.t - start })),
    ],
    meters: [
      { t: 0, value: meter },
      ...(s.meters ?? []).filter(inside).map((p) => ({ ...p, t: p.t - start })),
    ],
  };
}

export function estimateExport(
  s: Score,
  config: Settings,
  count: number,
  format: string,
  bitrate: number,
) {
  const clock = timeline(s, config.speed);
  const seconds = clock.total + (config.count ? clock.sec(s.bars[1]) : 0) + 1;
  const samples = Math.round(seconds * R);
  const bytes =
    count * (format === "wav" ? 44 + samples * 2 : seconds * bitrate * 125);
  const tracks = s.voices.length + Number(config.count || config.click);
  // Float tracks, one mix and PCM buffer, plus encoded files and the ZIP copy.
  const peak = samples * (tracks * 4 + 6) + bytes * (count > 1 ? 2 : 1);
  return { mib: (bytes / 1048576).toFixed(1), peak };
}

export function audio(s: Score, opt: Settings, bank: Int16Array) {
  const clock = timeline(s, opt.speed);
  const pad = opt.count ? clock.sec(s.bars[1]) : 0;
  const at = (t: number) => Math.round((pad + clock.sec(t)) * R);
  const size = at(s.bars.at(-1)!) + R;
  if (size * s.voices.length > 130000000) throw Error("歌曲过长，请拆分后导出");
  const tracks = s.voices.map(() => new Float32Array(size));
  const cache = new Map<string, Float32Array>();
  const notes = events(s);
  const natural = opt.naturalPiano ?? true;
  const toneFor = (voice: number) =>
    opt.trackTones?.[voice] || (voice === s.pianoTrack ? "柔和钢琴" : opt.tone);
  const melodyRoom = natural && s.voices.some((_, i) => i !== s.pianoTrack && toneFor(i) === "柔和钢琴");
  // Index merged notes so ties, rests and repeated pitches keep their articulation.
  const onsets = tracks.map(
    () => new Map<number, { pitches: Set<number>; end: number }>(),
  );
  if (melodyRoom) {
    for (const n of notes) {
      if (toneFor(n.v) !== "柔和钢琴" || (opt.expression && !n.g)) continue;
      const pitch = n.m + opt.shift;
      if (pitch < 1 || pitch > 127) continue;
      const voice = onsets[n.v];
      const end = at(n.t + n.d);
      const onset = voice.get(n.t) ?? { pitches: new Set<number>(), end };
      onset.pitches.add(n.m);
      onset.end = Math.max(onset.end, end);
      voice.set(n.t, onset);
    }
  }
  for (const e of notes) {
    const start = at(e.t),
      end = at(e.t + e.d),
      dur = end - start,
      m = e.m + opt.shift;
    if (m < 1 || m > 127 || dur <= 0) continue;
    const tone = toneFor(e.v);
    const instrument = instruments[tone];
    const soften = natural && tone === "柔和钢琴";
    // MIDI start and duration are rounded independently, including in saved scores.
    const voice = onsets[e.v];
    const boundary = e.t + e.d;
    const next = voice.get(boundary) ?? voice.get(boundary - 1) ?? voice.get(boundary + 1);
    const overlap = next && !next.pitches.has(e.m)
      ? Math.max(0, Math.min(9300, next.end - end))
      : 0;
    const final = end === size - R;
    const key = [tone, m, dur, final, overlap].join(":");
    let buf = cache.get(key);
    if (!buf) {
      const hold = final || overlap ? dur : dur - Math.min(Math.floor(dur / 8), 1300);
      const rel = instrument ? instrument.release : final ? 35000 : overlap || 3650;
      const attack = instrument?.attack ?? (soften ? 540 : 70);
      const brightness = soften ? 0.22 : 0.37;
      buf = new Float32Array(hold + rel);
      let n = Math.max(42, Math.min(75, Math.round(m / 3) * 3));
      if (m === 55 || m === 56) n = 57;
      const base = ((n - 42) / 3) * 8 * R,
        ratio = 2 ** ((m - n) / 12),
        freq = (2 * Math.PI * 440 * 2 ** ((m - 69) / 12)) / R;
      let prev = 0;
      for (let i = 0; i < buf.length; i++) {
        const idx = i * ratio,
          j = Math.floor(idx);
        let value = 0;
        if (instrument) {
          const phase = i * freq;
          const vibrato = tone === "长笛" || tone === "小提琴" ? 0.012 * Math.sin(i * 2 * Math.PI * 5 / R) : 0;
          value = 0.18 * instrument.harmonics.reduce(
            (sum, strength, harmonic) => sum + strength * Math.sin((harmonic + 1) * (phase + vibrato)), 0,
          );
        } else if (tone === "持续音" || tone === "管风琴") {
          const f = i * freq;
          value =
            0.19 *
            (Math.sin(f) +
              0.16 * Math.sin(2 * f) +
              (tone === "管风琴"
                ? 0.32 * Math.sin(f * 3) + 0.11 * Math.sin(f * 4)
                : 0)) *
            Math.min(1, i / 500);
        } else if (j < 8 * R - 1) {
          value =
            (bank[base + j] +
              (bank[base + j + 1] - bank[base + j]) * (idx - j)) /
            32768;
          if (tone === "柔和钢琴") {
            prev += brightness * (value - prev);
            value = prev;
          }
        }
        buf[i] =
          value *
          Math.min(1, i / attack) *
          Math.min(1, (buf.length - i) / rel) ** 3;
      }
      if (cache.size < 180 && buf.length < R * 3) cache.set(key, buf);
    }
    const dst = tracks[e.v],
      gain = opt.expression ? e.g : 1;
    for (let i = 0; i < buf.length && start + i < size; i++)
      dst[start + i] += buf[i] * gain;
  }
  tracks.forEach((track, voice) => {
    if ((voice === s.pianoTrack && toneFor(voice) === "柔和钢琴") ||
        (melodyRoom && toneFor(voice) === "柔和钢琴"))
      pianoRoom(track, opt.pianoReverb ?? 30);
  });
  let click: Float32Array | undefined;
  if (opt.count || opt.click) {
    click = new Float32Array(size);
    const met = (k: number, strong: boolean) => {
      for (let i = 0; i < 2000; i++)
        click![k + i] =
          0.23 * Math.sin(i * (strong ? 0.21 : 0.15)) * Math.exp(-i / 380);
    };
    const unit = (Q * 4) / (Number(s.meter.split("/")[1]) || 4);
    if (opt.count)
      for (let t = 0; t < s.bars[1]; t += unit)
        met(Math.round(R * clock.sec(t)), t === 0);
    if (opt.click)
      for (let i = 0; i < s.bars.length - 1; i++)
        for (
          let t = s.bars[i];
          t < s.bars[i + 1];
          t +=
            (Q * 4) /
            (Number(s.meters?.findLast((m) => m.t <= t)?.value.split("/")[1]) ||
              Number(s.meter.split("/")[1]) ||
              4)
        )
          met(at(t), s.bars[i] === t);
  }
  return { tracks, click, pad };
}
export function mix(
  tracks: Float32Array[],
  gains: number[],
  click?: Float32Array,
) {
  const tmp = click?.slice() ?? new Float32Array(tracks[0].length);
  tracks.forEach((t, j) => {
    if (gains[j]) for (let i = 0; i < t.length; i++) tmp[i] += t[i] * gains[j];
  });
  let peak = 0;
  for (let x of tmp) peak = Math.max(peak, Math.abs(x));
  const pcm = new Int16Array(tmp.length),
    k = 28500 / Math.max(0.4, peak);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(tmp[i] * k);
  return pcm;
}
export function wav(pcm: Int16Array) {
  let a = new Uint8Array(44 + pcm.byteLength),
    d = new DataView(a.buffer);
  a.set(
    new TextEncoder().encode("RIFF....WAVEfmt ....xx..xxxx....xxxxdata...."),
  );
  for (const [i, n] of [
    [4, a.length - 8],
    [16, 16],
    [24, R],
    [28, R * 2],
    [40, pcm.byteLength],
  ])
    d.setUint32(i, n, true);
  for (const [i, n] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    d.setUint16(i, n, true);
  a.set(new Uint8Array(pcm.buffer), 44);
  return a;
}
// An excerpt can contain only rests for a singer who enters later in the song.
export function exportVariants(
  s: Score,
  groups: boolean[],
  { shift, expression }: Pick<Settings, "shift" | "expression">,
  only?: string,
) {
  const active = new Set<number>();
  for (const n of events(s))
    if (n.m && (!expression || n.g) && n.m + shift >= 1 && n.m + shift <= 127)
      active.add(n.v);
  const seen = new Set<string>();
  return variants(s.voices, groups, s.accompaniment).filter((file) => {
    if (only && file.path !== only) return false;
    const gains = file.gains.map((gain, i) => (active.has(i) ? gain : 0));
    const key = gains.join(",");
    if (!gains.some(Boolean) || seen.has(key)) return false;
    file.gains = gains;
    seen.add(key);
    return true;
  });
}

export function variants(
  voices: string[],
  groups: boolean[],
  backing: number[] = [],
) {
  const files: { path: string; gains: number[] }[] = [];
  if (groups[0]) {
    const title = voices.length - backing.length === 1 ? "旋律" : "完整合唱";
    files.push({ path: "00-完整合唱/" + title, gains: voices.map(() => 1) });
  }
  ["独立声部", "突出声部", "缺声部练习"].forEach((g, j) => {
    if (groups[j + 1])
      voices.forEach(
        (v, i) =>
          !backing.includes(i) &&
          files.push({
            path:
              "0" +
              (j + 1) +
              "-" +
              g +
              "/" +
              (i + 1) +
              "-" +
              v.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_"),
            gains: voices.map((_, k) =>
              j === 2 ? +(k !== i) : k === i ? 1 : j === 1 ? 0.2 : 0,
            ),
          }),
      );
  });
  for (const f of files) {
    for (const v of backing) f.gains[v] = 0;
  }
  const minusOnlySinger = files.some((f) => !f.gains.some(Boolean));
  const audible = files.filter((f) => f.gains.some(Boolean));
  if (groups[4] && backing.length) {
    for (const f of [...audible])
      audible.push({
        path: "05-含伴奏/" + f.path,
        gains: f.gains.map((g, i) => (backing.includes(i) ? 0.4 : g)),
      });
  }
  if ((groups[4] || minusOnlySinger) && backing.length)
    audible.push({
      path: "04-伴奏/仅伴奏",
      gains: voices.map((_, v) => +backing.includes(v)),
    });
  const seen = new Set<string>();
  return audible.filter((f) => {
    const key = f.gains.join(",");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
