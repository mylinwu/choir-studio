export const Q = 10080;
export type Note = {
  t: number;
  d: number;
  m: number;
  v: number;
  g: number;
  pg?: number;
  x?: number;
  y?: number;
  tie?: boolean;
  staff?: number;
  written?: number;
};
export type PianoStyle = "classic" | "arpeggio" | "alberti" | "wide" | "triplet" | "wave" | "ballad" | "jazz";
export type PracticeSection = {
  name: string;
  from: number;
  to: number;
  voice: number;
  speed: number;
  hint: string;
};
export type Score = {
  sections?: PracticeSection[];
  title: string;
  author: string;
  key: string;
  meter: string;
  voices: string[];
  trackTones?: string[];
  tempo: { t: number; b: number }[];
  bars: number[];
  notes: Note[];
  issues: string[];
  pages: string[];
  original?: string;
  accompaniment?: number[];
  pianoTrack?: number;
  pianoStyle?: PianoStyle;
  engine?: string;
  blocked?: string[];
  tempoSource?: "original" | "inferred" | "manual";
  recognizedPages?: number;
  recognizedSystems?: number;
  recognitionMs?: number;
  image?: string;
  imageExt?: string;
  /** 原谱图片顺时针旋转角度，仅影响显示与坐标换算。 */
  imageRotation?: number;
  xml?: string;
  sharedStaffVoices?: boolean;
  revised?: boolean;
  meters?: { t: number; value: string }[];
};
export const satb = ["女高音", "女低音", "男高音", "男低音"];
export const colors = [
  "#D66B74",
  "#D69A42",
  "#439D85",
  "#607BC1",
  "#9275bd",
  "#4d8cab",
  "#bd768d",
  "#817660",
];
export const name = (n: number) =>
  n
    ? ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"][
        n % 12
      ] +
      (Math.floor(n / 12) - 1)
    : "休止";
export const clock = (s: number) =>
  [Math.floor(s / 60), Math.floor(s % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const empty = (title: string): Score => ({
  title,
  author: "",
  key: "",
  meter: "4/4",
  voices: [...satb],
  tempo: [{ t: 0, b: 100 }],
  bars: [0],
  notes: [],
  issues: [],
  pages: [],
});
export type Turn = 0 | 90 | 180 | 270;
export function turnPoint(x: number, y: number, r: number) {
  const d = ((Math.round(r / 90) * 90) % 360 + 360) % 360;
  if (d === 90) return { x: 1 - y, y: x };
  if (d === 180) return { x: 1 - x, y: 1 - y };
  if (d === 270) return { x: y, y: 1 - x };
  return { x, y };
}
export function bar(s: Score, t: number) {
  let i = s.bars.findIndex((b) => b > t);
  return i < 0 ? s.bars.length - 1 : Math.max(1, i);
}
export function check(s: Score) {
  if (
    !s ||
    typeof s.title !== "string" ||
    !Array.isArray(s.pages) ||
    !Array.isArray(s.issues) ||
    !Array.isArray(s.voices) ||
    !/^([1-9]\d?)\/(1|2|4|8|16|32)$/.test(s.meter) ||
    !Array.isArray(s.notes) ||
    !s.voices?.length ||
    s.voices.length > 32 ||
    !s.notes.some((n) => n.m) ||
    s.notes.length > 200000 ||
    s.bars.length < 2 ||
    s.bars[0] !== 0 ||
    s.bars.some(
      (b, i) => !Number.isFinite(b) || (i > 0 && b <= s.bars[i - 1]),
    ) ||
    !s.tempo.length ||
    s.tempo[0].t !== 0 ||
    s.tempo.some(
      (p, i) =>
        !(p.b >= 10 && p.b <= 400) ||
        !Number.isFinite(p.t) ||
        (i > 0 && s.tempo[i - 1].t >= p.t),
    )
  )
    throw Error("乐谱结构或速度信息无效");
  if (s.trackTones !== undefined &&
    (!Array.isArray(s.trackTones) || s.trackTones.length > s.voices.length ||
      s.trackTones.some((tone) => typeof tone !== "string" || tone.length > 40)))
    throw Error("无效音轨音色");
  if (
    s.imageRotation != null &&
    ![0, 90, 180, 270].includes(s.imageRotation)
  )
    throw Error("原谱旋转角度无效");
  if (
    s.meters?.some(
      (m) =>
        !Number.isFinite(m.t) || !/^([1-9]\d?)\/(1|2|4|8|16|32)$/.test(m.value),
    )
  )
    throw Error("无效拍号");
  if (
    s.sections !== undefined &&
    (!Array.isArray(s.sections) ||
      s.sections.some(
        (p) =>
          !p ||
          typeof p.name !== "string" ||
          !p.name.trim() ||
          typeof p.hint !== "string" ||
          !Number.isInteger(p.from) ||
          !Number.isInteger(p.to) ||
          p.from < 1 ||
          p.to < p.from ||
          p.to >= s.bars.length ||
          !Number.isInteger(p.voice) ||
          !s.voices[p.voice] ||
          !Number.isFinite(p.speed) ||
          p.speed < 50 ||
          p.speed > 150,
      ))
  )
    throw Error("练习段落的名称、小节、声部或速度无效");
  if (s.accompaniment?.some((v) => !Number.isInteger(v) || !s.voices[v]))
    throw Error("伴奏轨道无效");
  for (let n of s.notes)
    if (
      !Number.isSafeInteger(n.t) ||
      !Number.isSafeInteger(n.d) ||
      !Number.isInteger(n.m) ||
      n.m < 0 ||
      n.m > 127 ||
      !Number.isInteger(n.v) ||
      !s.voices[n.v] ||
      !(n.t >= 0 && n.d > 0 && n.d + n.t <= s.bars.at(-1)! + 1) ||
      !(n.g >= 0 && n.g <= 4)
    )
      throw Error("音符超出时间轴或声部范围");
}
export function events(s: Score) {
  const notes: Note[] = [],
    pending = new Map<string, Note>();
  for (const n of [...s.notes].sort((a, b) => a.t - b.t)) {
    if (!n.m) continue;
    const k = n.v + "-" + n.m,
      old = pending.get(k);
    if (old && old.t + old.d === n.t) {
      old.d += n.d;
      if (!n.tie) pending.delete(k);
    } else {
      const e = { ...n };
      notes.push(e);
      if (n.tie) pending.set(k, e);
    }
  }
  return notes;
}
export function timeline(s: Score, speed = 100) {
  let total = 0;
  const seg = s.tempo.map(({ b, t }, i) => {
    const at = total,
      unit = (60 * 100) / (b * speed * Q);
    total += ((s.tempo[i + 1]?.t ?? s.bars.at(-1)!) - t) * unit;
    return { t, at, unit };
  });
  return {
    total,
    sec: (t: number) => {
      let a = seg.findLast((x) => x.t <= t) || seg[0];
      return a.at + (t - a.t) * a.unit;
    },
    tick: (x: number) => {
      let a = seg.findLast((a) => a.at <= x) || seg[0];
      return Math.round(a.t + (x - a.at) / a.unit);
    },
  };
}
export function split(ns: Note[], a: number, b: number) {
  const until = [0, 0];
  const byTime = new Map<number, Note[]>();
  for (let n of ns) {
    if (!byTime.has(n.t)) byTime.set(n.t, []);
    byTime.get(n.t)!.push(n);
  }
  let ambiguous = false;
  for (let [t, group] of [...byTime].sort((x, y) => x[0] - y[0])) {
    group.sort((a, b) => b.m - a.m);
    if (group.length === 1 && until.every((end) => end <= t)) {
      ambiguous = true;
      group.push({ ...group[0] });
    }
    if (group.length > 2) ambiguous = true;
    group.forEach((n, i) => {
      const j = group.length === 1 && until[0] > t ? 1 : Math.min(i, 1);
      n.v = j ? b : a;
      until[j] = t + n.d;
      if (!ns.includes(n)) ns.push(n);
    });
  }
  return ambiguous;
}
export function diagnostics(s: Score) {
  const alerts = new Set<string>();
  for (const v of s.voices.keys()) {
    if (s.accompaniment?.includes(v)) continue;
    let prev: Note | undefined;
    for (const n of s.notes
      .filter((n) => n.v === v && n.m)
      .sort((a, b) => a.t - b.t)) {
      const label = s.voices[v] + " · 第 " + bar(s, n.t) + " 小节";
      if (prev && prev.t + prev.d > n.t) alerts.add(label + " 有重叠音");
      if (prev?.tie && (prev.m !== n.m || prev.t + prev.d !== n.t))
        alerts.add(label + " 延音未连接");
      if (prev && Math.abs(prev.m - n.m) > 16)
        alerts.add(label + " 音高跳进较大");
      prev = n;
    }
    if (prev?.tie) alerts.add(s.voices[v] + " 末音没有延音目标");
  }
  return [...alerts];
}
