import { legacyChoir } from "./type3.ts";
import { vector } from "./vector.ts";
import * as mupdf from "mupdf";
import { empty, Q, satb, type Note, type Score } from "./core.ts";
type Glyph = { k: number; x: number; y: number; size: number };
type Shape = {
  x: number;
  y: number;
  r: number;
  b: number;
  curve: boolean;
  fill: boolean;
};
export function scan(p: mupdf.Page) {
  const g: Glyph[] = [],
    paths: Shape[] = [],
    text: { word: string; x: number; y: number }[] = [];
  const type3: Glyph[] = [],
    lines: Shape[] = [];
  let encore = false;
  function path(a: mupdf.Path, m: mupdf.Matrix, fill: boolean) {
    let x = Infinity,
      y = x,
      r = -x,
      b = r,
      curve = false;
    function point(u: number, v: number) {
      let l = u * m[0] + v * m[2] + m[4],
        t = u * m[1] + v * m[3] + m[5];
      x = Math.min(l, x);
      y = Math.min(t, y);
      r = Math.max(l, r);
      b = Math.max(t, b);
    }
    let px = 0,
      py = 0;
    function move(u: number, v: number) {
      point(u, v);
      px = u * m[0] + v * m[2] + m[4];
      py = u * m[1] + v * m[3] + m[5];
    }
    a.walk({
      moveTo: move,
      lineTo(u, v) {
        const a = px,
          b = py;
        move(u, v);
        if (!fill && Math.abs(py - b) > 10)
          lines.push({ x: a, y: b, r: px, b: py, fill, curve });
      },
      curveTo(u, v, w, z, l, t) {
        curve = true;
        point(u, v);
        point(w, z);
        point(l, t);
      },
    });
    paths.push({ x, y, r, b, curve, fill });
  }
  const dev = new mupdf.Device({
    fillText(t, m) {
      let word = "",
        left = 0,
        top = 0;
      function flush() {
        if (word.trim()) text.push({ word: word.trim(), x: left, y: top });
        word = "";
      }
      t.walk({
        showGlyph(f, tr, gid, u) {
          let a = mupdf.Matrix.concat(tr, m),
            x = a[4],
            y = a[5],
            size = Math.hypot(a[0], a[1]);
          let legacy = f.getName().includes("Anastasia");
          if (/^T\d+$/.test(f.getName())) type3.push({ k: gid, x, y, size });
          if (legacy) encore = true;
          if (legacy || (u >= 0xe000 && u <= 0xf8ff))
            g.push({ x, y, size, k: legacy ? gid : u });
          else if (u >= 32 && u < 65535) {
            if (Math.abs(top - y) > 1) flush();
            if (!word) {
              left = x;
              top = y;
            }
            word += String.fromCodePoint(u);
          }
        },
      });
      flush();
    },
    strokePath(a, _, m) {
      path(a, m, false);
    },
    fillPath(a, _, m) {
      path(a, m, true);
    },
  });
  p.run(dev, mupdf.Matrix.identity);
  dev.close();
  dev.destroy();
  return { g, paths, text, encore, type3, lines };
}
const keyNames = [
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
function pitch(n: number, sign: number, acc?: number) {
  let natural = 12 * (1 + Math.floor(n / 7)) + [0, 2, 4, 5, 7, 9, 11][n % 7];
  return (
    natural +
    (acc ??
      ((sign > 0 ? [3, 0, 4, 1, 5, 2, 6] : [6, 2, 5, 1, 4, 0, 3])
        .slice(0, Math.abs(sign))
        .includes(n % 7)
        ? Math.sign(sign)
        : 0))
  );
}
const lengths: Record<number, number> = {
  0xe0a2: 4,
  0xe0a3: 2,
  0xe0a4: 1,
  0xe4e3: 4,
  0xe4e4: 2,
  0xe4e5: 1,
  0xe4e6: 0.5,
  0xe4e7: 0.25,
};
function numTempo(text: { word: string }[]) {
  const n = text.map((a) => a.word.match(/=\s*(\d{2,3})/)).find(Boolean);
  return n ? +n[1] : 96;
}
export function pdf(
  bytes: Uint8Array,
  title: string,
  progress = (n: number) => {},
  preview = true,
) {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf"),
    s = empty(title);
  const gains: number[] = [],
    curves: Shape[][] = [],
    pos = new Map<Note, [number, number, number]>();
  let units = 4 * Q,
    sign = 0,
    layout = 0;
  const warn = (m: string) => {
    if (!s.issues.includes(m)) s.issues.push(m);
  };
  if (doc.countPages() > 150) throw Error("请将超过 150 页的谱子分册导入");
  for (let pg = 0; pg < doc.countPages(); pg++) {
    const p = doc.loadPage(pg),
      [, , w, h] = p.getBounds();
    const { g, paths, text, encore, type3, lines } = scan(p);
    curves.push(paths.filter((a) => a.fill && a.curve));
    if (preview) {
      const scale = Math.min(1600 / w, 2500 / h);
      const pix = p.toPixmap(
        mupdf.Matrix.scale(scale, scale),
        mupdf.ColorSpace.DeviceGray,
      );
      let bin = "",
        data = pix.asPNG();
      for (let i = 0; i < data.length; i += 16384)
        bin += String.fromCharCode(...data.subarray(i, i + 16384));
      s.pages.push("data:image/png;base64," + btoa(bin));
      pix.destroy();
    }
    p.destroy();
    if (!pg) {
      const num = text.map((a) => a.word.match(/=\s*(\d{2,3})/)).find(Boolean);
      s.tempo[0].b = num
        ? +num[1]
        : text.some((a) => /allegro/i.test(a.word))
          ? 120
          : 100;
      if (!num) warn("未读到数字速度，请确认练习速度");
      const heading = text.find(
        (t) =>
          t.x > w * 0.28 &&
          t.x < w * 0.62 &&
          t.y < h * 0.1 &&
          /^[A-Za-z][A-Za-z ]{4,}$/.test(t.word),
      );
      if (heading && g.length) s.title = heading.word;
      if (g.length)
        s.author =
          text.find(
            (a) =>
              a.x > w * 0.6 && a.y < h * 0.12 && /[A-Za-z]{3}/.test(a.word),
          )?.word || "";
    }
    const clefs = g
      .filter((a) =>
        encore ? [8, 33].includes(a.k) : [0xe050, 0xe052, 0xe062].includes(a.k),
      )
      .sort((a, b) => a.y - b.y);
    if (
      !clefs.length &&
      type3.length &&
      legacyChoir(s, type3, lines, pg, w, h, text.map((a) => a.word).join(" "))
    ) {
      progress((pg + 1) / doc.countPages());
      continue;
    }
    if (!clefs.length && paths.length) {
      s.engine = "矢量谱";
      if (!pg) {
        s.tempo[0].b = numTempo(text);
        s.issues.push("拍号与调性请按原稿核对");
      }
      vector(s, paths, pg, w, h);
      continue;
    }
    if (!clefs.length)
      throw Error(
        "第 " +
          (pg + 1) +
          " 页没有可读取的电子谱号。请使用 MusicXML 或先用扫描识谱工具转换。",
      );
    const systems: Glyph[][] = [];
    for (const c of clefs) {
      const last = systems.at(-1)?.at(-1);
      if (
        !last ||
        (encore && c.k === 8) ||
        (!encore &&
          (g.some(
            (a) => a.k === 0xe003 && Math.abs(c.y - a.y) < c.size * 1.4,
          ) ||
            c.y - last.y > last.size * 6))
      )
        systems.push([]);
      systems.at(-1)!.push(c);
    }
    for (const sys of systems) {
      const origin = s.bars.at(-1)!,
        width = sys[0].size / 8;
      let end = origin,
        ends: number[] = [];
      if (!layout) {
        layout = sys.length;
        if (layout === 1) s.voices = ["旋律"];
        if (layout > 4)
          s.voices = Array.from(
            { length: layout },
            (_, i) => "声部 " + (i + 1),
          );
      }
      if (sys.length !== layout)
        warn("第 " + s.bars.length + " 小节谱表数量变化，请校对合并和休止");
      if (sys.length === 3) warn("三行谱暂按上两行女声、末行男声处理，请核对");
      for (const [i, c] of sys.entries()) {
        const bass = [33, 0xe062].includes(c.k),
          base = c.y + (encore ? 0 : (bass ? 6 : 2) * width),
          step = bass ? 18 : c.k === 0xe052 ? 23 : 30;
        const local = g
          .filter((a) => a.y - base < 6 * width && a.y - base > -15.5 * width)
          .sort((a, b) => a.x - b.x);
        const ks = local.filter(
          (a) =>
            a.x > c.x &&
            a.x < c.x + width * (encore ? 14 : 12) &&
            [...(encore ? [68] : [0xe260, 0xe262])].includes(a.k),
        );
        if (!i) {
          sign = ks.reduce((n, a) => n + (a.k === 0xe262 ? 1 : -1), 0);
          if (!s.key) s.key = keyNames[7 + sign] || "";
        }
        const clefStart = ks.at(-1)?.x ?? c.x;
        const startKey = local.filter(
          (a) =>
            a.x > clefStart &&
            a.x < clefStart + width * 10 &&
            a.k >= 0xe080 &&
            a.k <= 0xe089,
        );
        if (!i && startKey.length === 2) {
          let [n, d] = startKey.map((a) => a.k - 0xe080);
          if (n && d) {
            s.meter = n + "/" + d;
            units = (4 * Q * n) / d;
          }
        }
        if (encore && !local.some((a) => a.k === 22) && origin === 0)
          warn("未识别拍号，按 4/4 处理");
        const label = text.find(
          (t) =>
            t.x < c.x &&
            Math.abs(t.y - base + width * 3) < width * 4 &&
            /^(soprano|alto|tenor|bass|[satb]\.?)$/i.test(t.word),
        );
        const named = label ? "satb".indexOf(label.word[0].toLowerCase()) : -1;
        const v =
          named >= 0 && layout >= 3 ? named : sys.length === 2 ? i * 2 : i;
        const pair =
          (sys.length === 2 && named < 0) ||
          (sys.length === 3 && i === 2 && named < 0);
        while (s.voices.length < v + (pair ? 2 : 1))
          s.voices.push(
            satb[s.voices.length] || "声部 " + (s.voices.length + 1),
          );
        let bars = encore
          ? [w]
          : paths
              .filter(
                (a) =>
                  !a.fill &&
                  Math.abs(a.y - base) < 0.2 * width &&
                  a.y === a.b &&
                  a.r - a.x > 10 * width,
              )
              .map((a) => a.r)
              .sort((a, b) => a - b);
        if (!bars.length) throw Error("无法定位第 " + (pg + 1) + " 页的小节线");
        const beams = paths.filter(
          (a) =>
            a.fill &&
            !a.curve &&
            a.b - a.y < 8 * width &&
            a.y > base - 17 * width &&
            a.y < base + 8 * width,
        );
        const num = local.find(
          (a) =>
            a.k >= 0xe081 &&
            a.k <= 0xe089 &&
            Math.abs(a.y - base + 11 * width) < 1.3 * width &&
            a.x > clefStart + width * 8,
        );
        let tick = origin;
        for (const [j, right] of bars.entries()) {
          const left = bars[j - 1] || 0;
          const list = local.filter((a) => a.x > left && a.x < right);
          const heads = list.filter((a) =>
            encore ? [205, 169, 209, 89].includes(a.k) : a.k in lengths,
          );
          if (num && num.x > left && num.x < right && !heads.length) {
            for (let k = 0; k < num.k - 0xe080; k++) {
              s.notes.push({
                v,
                t: tick,
                d: units,
                m: 0,
                g: 1,
                staff: i,
                pg,
                x: num.x / w,
                y: base / h,
              });
              tick += units;
            }
            continue;
          }
          const times = [tick, tick],
            acc = new Map<number, number>();
          let lastX = -100,
            idx = 0;
          for (const a of list) {
            const { x, y, k } = a,
              ht = Math.round((base - y) / width);
            if (!encore && k >= 0xe260 && k <= 0xe262 && !ks.includes(a))
              acc.set(ht, k - 0xe261);
            if (!encore && [0xe520, 0xe522, 0xe52f].includes(k))
              gains[v] = k === 0xe520 ? 0.47 : k === 0xe52f ? 1.17 : 1;
            if (!heads.includes(a)) continue;
            const m =
              encore || k <= 0xe0a4 ? pitch(step + ht, sign, acc.get(ht)) : 0;
            let len = encore ? (k === 89 ? 4 : k === 209 ? 2 : 1) : lengths[k];
            if (encore) {
              if (
                local.some(
                  (q) =>
                    [76, 44].includes(q.k) && Math.abs(q.x - x) < width * 0.3,
                )
              )
                len = 0.5;
              if (
                local.some(
                  (q) =>
                    q.k === 16 &&
                    q.x - x > 2.4 * width &&
                    q.x - x < 3.6 * width,
                )
              )
                len *= 1.5;
            } else {
              if (k === 0xe0a4) {
                const flag = local.find(
                  (q) =>
                    q.k >= 0xe240 &&
                    q.k <= 0xe245 &&
                    Math.abs(q.x - x - (q.k % 2 ? 0 : 2.4 * width)) <
                      0.18 * width &&
                    Math.abs(q.y - y) > 4 * width &&
                    Math.abs(q.y - y) < 11 * width,
                );
                const beam = beams.filter((r) => {
                  let stem = x + (r.y < y ? 2.3 : 0.1) * width;
                  return (
                    r.x - 0.25 * width <= stem &&
                    stem <= r.r + 0.25 * width &&
                    Math.abs(r.y - y) > 2.6 * width
                  );
                }).length;
                len =
                  1 /
                  2 ** (flag ? 1 + Math.floor((flag.k - 0xe240) / 2) : beam);
              }
              if (
                list.some(
                  (q) =>
                    q.k === 0xe1e7 &&
                    q.x - x > 2.5 * width &&
                    q.x - x < 5.2 * width &&
                    Math.abs(q.y - y) < 1.2 * width,
                )
              )
                len *= 1.5;
            }
            const simultaneous = heads.filter(
              (n) => Math.abs(n.x - x) < width * 0.24,
            );
            idx = pair
              ? simultaneous.length > 1
                ? +(y > Math.min(...simultaneous.map((n) => n.y)) + 0.1)
                : times[0] !== times[1]
                  ? +(times[1] < times[0])
                  : +(len >= 4 && ht < 4)
              : 0;
            if (!pair && Math.abs(lastX - x) < width * 0.24)
              warn("检测到同谱和弦，请检查声部分配");
            lastX = x;
            let n: Note = {
              v: v + idx,
              t: times[idx],
              m,
              d: Math.round(len * Q),
              g: gains[v] || 1,
              pg,
              x: x / w,
              y: y / h,
              staff: i,
            };
            pos.set(n, [x, y, width]);
            s.notes.push(n);
            const single =
              pair &&
              simultaneous.length === 1 &&
              times[0] === times[1] &&
              !heads.some((z) => z !== a && Math.abs(z.x - x) < width * 1.1);
            if (single) {
              const copy = { ...n, v: v + 1 - idx };
              s.notes.push(copy);
              pos.set(copy, [x, y, width]);
              times[1 - idx] += n.d;
              if (m)
                warn("第 " + (s.bars.length + j) + " 小节单音暂按齐唱，请核对");
            }
            times[idx] += n.d;
          }
          let next = Math.max(...times);
          if (!encore && next - tick !== units)
            warn("第 " + (s.bars.length + j) + " 小节时值不齐，请校对");
          if (pair && times[0] !== times[1])
            warn(
              "第 " + (s.bars.length + j) + " 小节共用谱表，请确认齐唱或休止",
            );
          tick = encore ? next : tick + units;
        }
        if (!encore && local.some((a) => a.x > bars.at(-1)! && a.k in lengths))
          throw Error("检测到小节线外的音符，请改用 MusicXML");
        end = Math.max(end, tick);
        ends.push(tick);
      }
      if (end <= origin || !units) throw Error("未能还原可演唱内容");
      if (ends.some((t) => t !== end))
        warn("第 " + s.bars.length + " 小节起各行时长不一致");
      for (let t = origin; t < end; t += units)
        s.bars.push(Math.min(end, t + units));
    }
    for (let mark of text.filter((a) => /maestoso/i.test(a.word))) {
      const n = s.notes.find(
        (n) =>
          n.pg === pg &&
          n.m &&
          n.x! * w > mark.x - 3 &&
          n.y! * h > mark.y &&
          n.y! * h < mark.y + 45,
      );
      if (n && n.t > s.tempo.at(-1)!.t) {
        s.tempo.push({ t: n.t, b: 88 });
        warn("Maestoso 暂设为 88 BPM，请确认");
      }
    }
    progress((pg + 1) / doc.countPages());
  }
  doc.destroy();
  for (let v = 0; v < s.voices.length; v++) {
    const ns = s.notes.filter((n) => n.v === v && n.m);
    ns.forEach((n, i) => {
      const b = ns[i + 1];
      if (!b || b.t !== n.t + n.d || b.m !== n.m) return;
      if (!pos.has(n) || !pos.has(b)) return;
      const [x, y, u] = pos.get(n)!,
        [xx, yy] = pos.get(b)!;
      const across = n.pg !== b.pg || xx < x;
      n.tie = curves[n.pg!].some(
        (r) =>
          r.x >= x - 0.3 * u &&
          r.x <= x + 5 * u &&
          Math.abs((r.y + r.b) / 2 - y) < 4.5 * u &&
          (across
            ? r.r > x + 6 * u
            : Math.abs(r.r - xx) < 2.5 * u && Math.abs(y - yy) < 0.4 * u),
      );
    });
  }
  return s;
}
