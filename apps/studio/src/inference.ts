import { Q, type Score } from "./core";
export function suggestTempo(text: string) {
  for (const [word, b] of Object.entries({
    "allegro moderato": 112,
    "andante moderato": 88,
    largo: 52,
    adagio: 66,
    andante: 80,
    moderato: 100,
    allegro: 128,
    vivace: 152,
    presto: 180,
    maestoso: 88,
  })) {
    if (text.toLowerCase().includes(word)) return b;
  }
  return 96;
}
export function inferMeter(s: Score) {
  const counts = new Map<number, number>();
  for (let i = 1; i < s.bars.length; i++) {
    const beats = (s.bars[i] - s.bars[i - 1]) / Q;
    counts.set(beats, (counts.get(beats) || 0) + 1);
  }
  const winner = [...counts].sort((a, b) => b[1] - a[1])[0];
  const meters: Record<string, string> = {
    2: "2/4",
    3: "3/4",
    4: "4/4",
    4.5: "9/8",
    5: "5/4",
    6: "12/8",
  };
  s.meter = meters[winner?.[0]] || "4/4";
  s.issues.push("拍号不清，按小节时值暂用 " + s.meter + "，请核对复拍子和弱起");
}
export function assess(s: Score) {
  if (!s.accompaniment?.length) {
    const indices = s.voices.flatMap((v, i) =>
      /piano|钢琴|伴奏|klavier|accomp|keyboard/i.test(v) ? [i] : [],
    );
    if (indices.length && indices.length < s.voices.length)
      s.accompaniment = indices;
  }
  if (!s.key && !s.issues.some((x) => x.startsWith("调号"))) {
    const notes = s.notes.filter((n) => n.m);
    const last = notes.at(-1);
    if (last) {
      const tonic = Math.min(
        ...notes.filter((n) => n.t === last.t).map((n) => n.m),
      );
      s.key =
        ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"][
          tonic % 12
        ] + " ?";
      s.issues.push(
        "调号未读到，按末和弦低音给出候选 " + s.key + "，请核对原谱",
      );
    }
  }
  if (s.issues.some((x) => /未读到数字速度|未识别速度/.test(x)))
    s.tempoSource = "inferred";
  s.issues = [...new Set(s.issues)];
}
export function blockers(s: Score) {
  const errors = [...(s.blocked || [])];
  const starts = new Set<number>();
  const end = s.bars.at(-1)!;
  for (const n of s.notes) {
    if (n.t < 0 || n.d <= 0 || n.d + n.t > end + 1)
      errors.push("有音符超出时间轴");
    if (n.m) starts.add(n.t);
  }
  if (!starts.size) errors.push("全曲无有效起音");
  if (
    s.engine === "Audiveris" &&
    s.issues.filter((x) => x.includes("时值不齐")).length >
      Math.max(4, s.bars.length)
  )
    errors.push("多声部节奏严重错位，请重新识别或更换原稿");
  return [...new Set(errors)];
}
