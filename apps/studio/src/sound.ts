import { Q, events, timeline, type Score } from "./core";
export type Settings = {
  speed: number;
  shift: number;
  tone: string;
  expression: boolean;
  pianoReverb?: number;
  count: boolean;
  click: boolean;
};
export const R = 44100;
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

export function audio(s: Score, opt: Settings, bank: Int16Array) {
  const clock = timeline(s, opt.speed);
  const pad = opt.count ? clock.sec(s.bars[1]) : 0;
  const at = (t: number) => Math.round((pad + clock.sec(t)) * R);
  const size = at(s.bars.at(-1)!) + R;
  if (size * s.voices.length > 130000000) throw Error("歌曲过长，请拆分后导出");
  const tracks = s.voices.map(() => new Float32Array(size));
  const cache = new Map<string, Float32Array>();
  for (const e of events(s)) {
    const start = at(e.t),
      end = at(e.t + e.d),
      dur = end - start,
      m = e.m + opt.shift;
    if (m < 1 || m > 127 || dur <= 0) continue;
    const tone = e.v === s.pianoTrack ? "柔和钢琴" : opt.tone;
    const key = tone + ":" + m + ":" + dur + ":" + (end === size - R);
    let buf = cache.get(key);
    if (!buf) {
      const hold =
          dur - (end === size - R ? 0 : Math.min(Math.floor(dur / 8), 1300)),
        rel = end === size - R ? 35000 : 3650;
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
        if (tone === "持续音" || tone === "管风琴") {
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
            prev += 0.37 * (value - prev);
            value = prev;
          }
        }
        buf[i] =
          value *
          Math.min(1, i / 70) *
          Math.min(1, (buf.length - i) / rel) ** 3;
      }
      if (cache.size < 180 && buf.length < R * 3) cache.set(key, buf);
    }
    const dst = tracks[e.v],
      gain = opt.expression ? e.g : 1;
    for (let i = 0; i < buf.length && start + i < size; i++)
      dst[start + i] += buf[i] * gain;
  }
  if (s.pianoTrack != null && tracks[s.pianoTrack])
    pianoRoom(tracks[s.pianoTrack], opt.pianoReverb ?? 30);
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
export function variants(
  voices: string[],
  groups: boolean[],
  backing: number[] = [],
) {
  const files: { path: string; gains: number[] }[] = [];
  if (groups[0])
    files.push({ path: "00-完整合唱/完整合唱", gains: voices.map(() => 1) });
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
    // Omitting the only singer leaves just the piano for practice.
    if (!f.gains.some(Boolean)) {
      for (const v of backing) f.gains[v] = 1;
    }
  }
  if (groups[4] && backing.length) {
    for (const f of [...files])
      files.push({
        path: "05-含伴奏/" + f.path,
        gains: f.gains.map((g, i) => (backing.includes(i) ? 0.4 : g)),
      });
    files.push({
      path: "04-伴奏/钢琴伴奏",
      gains: voices.map((_, v) => +backing.includes(v)),
    });
  }
  return files;
}
