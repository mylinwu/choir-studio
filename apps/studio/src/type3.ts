import { Q, type Score, type Note } from "./core.ts";
type Symbol = { k: number; x: number; y: number; size: number };
type Line = { x: number; y: number; r: number; b: number };
const heads = [143, 186, 88],
  rests = [142, 164, 174, 122];
// Type3 family with six staves. Require repeated clefs, staff labels and matching geometry.
export function legacyChoir(
  s: Score,
  marks: Symbol[],
  lines: Line[],
  pg: number,
  w: number,
  h: number,
  words: string,
) {
  const clefs = marks
    .filter((a) => a.k === 9 || a.k === 34)
    .sort((a, b) => a.y - b.y);
  if (
    !clefs.length ||
    clefs.length % 6 ||
    (!pg &&
      !(/sopran/i.test(words) && /tenor/i.test(words) && /bass/i.test(words)))
  )
    return false;
  if (!pg) {
    s.voices = ["女高音", "女低音", "男高音", "男低音", "钢琴右手", "钢琴左手"];
    s.accompaniment = [4, 5];
    s.engine = "Type3";
    s.tempo[0].b = /allegro\s*moderato/i.test(words) ? 112 : s.tempo[0].b;
    s.issues.push(
      "旧式字形谱按六谱表分配，请确认男高音八度、连线、休止与钢琴节奏",
    );
  }
  for (let row = 0; row < clefs.length; row += 6) {
    const sys = clefs.slice(row, row + 6);
    if (sys.map((a) => a.k).join() != [9, 9, 9, 34, 9, 34].join()) return false;
    const c = sys[0],
      u = c.size / 4,
      eps = u * 0.32;
    const rights = lines
      .filter(
        (l) =>
          Math.abs(l.r - l.x) < 0.1 &&
          Math.abs(Math.abs(l.b - l.y) - 4 * u) < eps &&
          Math.abs(Math.min(l.b, l.y) - c.y + 3 * u) < eps &&
          l.x > c.x + 5 * u,
      )
      .map((l) => l.x)
      .sort((a, b) => a - b)
      .filter((x, i, a) => !i || x - a[i - 1] > u);
    if (!rights.length) return false;
    const sharp = marks.filter(
      (a) =>
        a.k === 6 &&
        a.x > c.x &&
        a.x < c.x + 7 * u &&
        Math.abs(a.y - c.y) < 4 * u,
    ).length;
    s.key = ["C", "G", "D", "A", "E", "B", "F♯", "C♯"][sharp] ?? "";
    s.meter = "4/4";
    let left = c.x + 4 * u;
    for (const right of rights) {
      const origin = s.bars.at(-1)!;
      const anchors: { x: number; t: number }[] = [];
      for (const [v, cl] of sys.entries()) {
        const bass = cl.k === 34;
        const center = cl.y + (bass ? 1 : -1) * u;
        const subset = marks.filter(
          (a) =>
            a.x >= left - eps &&
            a.x < right - eps &&
            Math.abs(a.y - center) < (v < 4 ? 5 : 4.5) * u,
        );
        const ns = subset
          .filter((a) => heads.includes(a.k) || rests.includes(a.k))
          .sort((a, b) => a.x - b.x);
        const clusters: Symbol[][] = [];
        for (const n of ns) {
          const last = clusters.at(-1);
          if (last && Math.abs(n.x - last[0].x) < u * 0.65) last.push(n);
          else clusters.push([n]);
        }
        const steps = clusters.map((g) => {
          const a = g[0],
            flag = subset.find(
              (f) =>
                [44, 52, 75, 83].includes(f.k) &&
                Math.abs(f.x - a.x - ([75, 83].includes(f.k) ? u * 1.08 : 0)) <
                  eps,
            );
          const base =
            (
              { 88: 4, 186: 2, 142: 1, 164: 0.5, 174: 2, 122: 4 } as Record<
                number,
                number
              >
            )[a.k] ?? (flag ? ([52, 83].includes(flag.k) ? 0.25 : 0.5) : 1);
          const dot = subset.some(
            (f) =>
              f.k === 17 &&
              Math.abs(f.x - a.x - u * 1.65) < 0.42 * u &&
              Math.abs(f.y - a.y) < u,
          );
          return {
            g,
            base,
            d: base * (dot ? 1.5 : 1),
            fixed: !!flag || a.k !== 143 || dot,
          };
        });
        // Fit beamed notes against the bar length, preferring simultaneous onsets across voices.
        let states = new Map<number, { cost: number; d: number[] }>([
          [0, { cost: 0, d: [] }],
        ]);
        for (const st of steps) {
          const next = new Map<number, { cost: number; d: number[] }>();
          for (const [t, trial] of states)
            for (const d of st.fixed ? [st.d] : [1, 0.5, 0.25]) {
              const x = st.g[0].x,
                near = anchors.find((a) => Math.abs(a.x - x) < u * 0.72);
              const cost =
                trial.cost +
                (d === st.d ? 0 : d === 0.5 ? 1 : 2) +
                (near ? Math.abs(near.t - t) * 12 : 0);
              if (t + d <= 4 && cost < (next.get(t + d)?.cost ?? Infinity))
                next.set(t + d, { cost, d: [...trial.d, d] });
            }
          states = next;
        }
        const fitted = states.get(4);
        if (!fitted && v < 4)
          s.issues.push(
            "第 " + s.bars.length + " 小节 " + s.voices[v] + " 节奏需要核对",
          );
        const acc = new Map<number, number>();
        let t = 0;
        for (const [i, st] of steps.entries()) {
          const x = st.g[0].x;
          const near = anchors.find((a) => Math.abs(a.x - x) < u * 0.72);
          if (v >= 4 && near) t = near.t;
          if (t >= 4) break;
          if (v < 4 && fitted) anchors.push({ x, t });
          const d = Math.min(4 - t, fitted?.d[i] ?? st.d);
          for (const a of st.g) {
            if (!heads.includes(a.k)) continue;
            const degree =
              (bass ? 18 : 30) +
              Math.round(((cl.y + (bass ? 3 : 1) * u - a.y) * 2) / u);
            const sign = subset.find(
              (f) =>
                [6, 79].includes(f.k) &&
                a.x - f.x > 0 &&
                a.x - f.x < 1.65 * u &&
                Math.abs(a.y - f.y) < eps,
            );
            if (sign) acc.set(degree, sign.k === 6 ? 1 : 0);
            const written =
              12 * (1 + Math.floor(degree / 7)) +
              [0, 2, 4, 5, 7, 9, 11][degree % 7] +
              (acc.get(degree) ??
                Number(
                  [3, 0, 4, 1, 5, 2, 6].slice(0, sharp).includes(degree % 7),
                ));
            const n: Note = {
              v,
              t: origin + t * Q,
              d: d * Q,
              m: written - (v === 2 ? 12 : 0),
              written,
              g: 1,
              staff: v,
              x: (x + 0.55 * u) / w,
              y: a.y / h,
              pg,
            };
            s.notes.push(n);
          }
          t += d;
        }
      }
      s.bars.push(origin + 4 * Q);
      left = right;
    }
  }
  return true;
}
