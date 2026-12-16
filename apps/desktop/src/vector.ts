import { Q, type Score } from "./core.ts";
type Path = {
  x: number;
  y: number;
  r: number;
  b: number;
  fill: boolean;
  curve: boolean;
};
const X = (p: Path) => (p.x + p.r) / 2,
  Y = (p: Path) => (p.y + p.b) / 2,
  W = (p: Path) => p.r - p.x,
  H = (p: Path) => p.b - p.y;
// Segmented staves and individually outlined, filled heads on a two-staff hymnal.
export function vector(
  s: Score,
  paths: Path[],
  pg: number,
  w: number,
  h: number,
) {
  const lines = paths.filter((p) => W(p) > 25 && H(p) < 0.1);
  const bars: { x: number; r: number; y: number; u: number }[] = [];
  for (const l of lines) {
    const group = lines
      .filter(
        (a) =>
          Math.abs(a.x - l.x) < 0.1 && Math.abs(a.r - l.r) < 0.1 && a.y >= l.y,
      )
      .sort((a, b) => a.y - b.y);
    if (group.length < 5) continue;
    const u = group[1].y - l.y;
    if (
      u < 2 ||
      u > 15 ||
      group.slice(1, 5).some((a, i) => Math.abs(a.y - l.y - u * (i + 1)) > 0.1)
    )
      continue;
    bars.push({ x: l.x, r: l.r, y: l.y, u });
  }
  const bad = () => {
    throw Error("矢量谱结构不明确，需增强识谱");
  };
  if (!bars.length || bars.length % 2) bad();
  const rows = [...new Set(bars.map((b) => b.y))].sort((a, b) => a - b);
  if (rows.length % 2) bad();
  let used = 0;
  for (let row = 0; row < rows.length; row += 2) {
    const treble = bars
      .filter((b) => b.y === rows[row])
      .sort((a, b) => a.x - b.x);
    for (const b of treble) {
      const { u } = b,
        origin = s.bars.at(-1)!,
        ends = [origin, origin, origin, origin];
      for (let k = 0; k < 2; k++) {
        const top = rows[row + k];
        if (!bars.some((a) => a.y === top && Math.abs(b.x - a.x) < 0.2)) bad();
        const near = paths.filter(
          (p) =>
            X(p) > b.x &&
            X(p) < b.r &&
            Y(p) > top - 4 * u &&
            Y(p) < top + 8 * u,
        );
        const heads = near.filter(
          (p) =>
            p.fill &&
            p.curve &&
            Math.abs(W(p) / u - 1.25) < 0.08 &&
            Math.abs(H(p) / u - 1.06) < 0.08,
        );
        if (!heads.length) bad();
        const taken = new Set<Path>(),
          acc = new Map<number, number>();
        for (const a of heads.sort((a, b) => X(a) - X(b))) {
          const x = X(a),
            y = Y(a),
            q = Math.round(((top + 4 * u - y) * 2) / u) + (k ? 18 : 30);
          const stem = near
            .filter(
              (p) =>
                !taken.has(p) &&
                W(p) < 0.1 &&
                H(p) > 1.4 * u &&
                (p.x - x) * (Y(p) - y) < 0 &&
                Math.abs(p.x - x) < 0.7 * u &&
                Math.min(Math.abs(p.y - y), Math.abs(p.b - y)) < 0.43 * u,
            )
            .sort((a, b) => Math.abs(Y(a) - y) - Math.abs(Y(b) - y))[0];
          if (!stem) bad();
          taken.add(stem);
          const up = Y(stem) < y,
            v = k * 2 + (up ? 0 : 1),
            tip = up ? stem.y : stem.b;
          const dot = near.some(
            (p) =>
              p.fill &&
              p.curve &&
              Math.abs(W(p) / u - 0.4) < 0.06 &&
              X(p) - x > 0.6 * u &&
              X(p) - x < 1.4 * u &&
              Math.abs(Y(p) - y) < 0.61 * u,
          );
          const flag = near.some(
            (p) =>
              p.fill &&
              ((p.curve &&
                Math.abs(W(p) / u - 1.1) < 0.08 &&
                Math.abs(H(p) / u - 2.78) < 0.1 &&
                Math.abs(p.x - stem.x) < 0.2 * u &&
                Math.abs((up ? p.y : p.b) - tip) < 0.5 * u) ||
                (!p.curve &&
                  W(p) > 2 * u &&
                  p.x < stem.x + 0.2 * u &&
                  p.r > stem.x - 0.2 * u &&
                  p.y < tip + 0.45 * u &&
                  p.b > tip - 0.45 * u)),
          );
          const sign = near.find(
            (p) =>
              p.fill &&
              W(p) > 0.54 * u &&
              W(p) < 0.88 * u &&
              H(p) > 2 * u &&
              H(p) < 3 * u &&
              x - p.r > 0 &&
              x - p.r < 2.3 * u &&
              Math.abs(Y(p) + (p.curve ? 0.56 * u : 0) - y) < 0.46 * u,
          );
          if (sign) acc.set(q, sign.curve ? -1 : W(sign) / u > 0.72 ? 1 : 0);
          const m =
            12 * (1 + Math.floor(q / 7)) +
            [0, 2, 4, 5, 7, 9, 11][q % 7] +
            (acc.get(q) || 0);
          const d = Q * (flag ? 0.5 : 1) * (dot ? 1.5 : 1);
          s.notes.push({
            t: ends[v],
            v,
            d,
            m,
            g: 1,
            pg,
            x: x / w,
            y: y / h,
            staff: k,
          });
          ends[v] += d;
          used++;
        }
      }
      if (new Set(ends).size > 1 || ends[0] === origin)
        throw Error("矢量时值不一致：" + s.bars.length + " " + ends.join(","));
      s.bars.push(ends[0]);
    }
  }
  if (!used) bad();
  s.issues.push("矢量谱按双谱表分配，请检查调号、临时升降和齐唱");
}
