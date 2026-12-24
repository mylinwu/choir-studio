import { addPiano, signatureKeys } from "./harmony";
import { inferMeter, suggestTempo } from "./inference";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";
import MidiLib from "@tonejs/midi";
import {
  empty,
  Q,
  type Note,
  type Score,
  split,
  satb,
  check,
  events,
} from "./core";
const { Midi } = MidiLib;
function readZip(data: Uint8Array) {
  let total = 0;
  return unzipSync(data, {
    filter: (e) => {
      total += e.originalSize;
      if (total > 128 * 1024 * 1024) throw Error("解压内容超过 128 MB");
      return true;
    },
  });
}
export function pack(s: Score, baseline?: Score, source = true) {
  const json = (a: unknown) => strToU8(JSON.stringify(a));
  const extra: Record<string, Uint8Array> = {};
  if (source && s.original)
    extra["sources/original.pdf"] = Uint8Array.from(atob(s.original), (c) =>
      c.charCodeAt(0),
    );
  if (source && s.image)
    extra["sources/image"] = Uint8Array.from(atob(s.image), (c) =>
      c.charCodeAt(0),
    );
  return zipSync(
    {
      ...extra,
      "manifest.json": json({ version: 2, title: s.title }),
      "mappings.json": json({
        voices: s.voices,
        accompaniment: s.accompaniment ?? [],
      }),
      "recognition.json": json({
        engine: s.engine,
        issues: s.issues,
        tempoSource: s.tempoSource,
        meters: s.meters,
      }),
      "score.json": json({
        ...s,
        original: undefined,
        image: undefined,
        pages: source ? s.pages : [],
        xml: source ? s.xml : undefined,
      }),
      "corrections.json": json(
        baseline
          ? {
              ...baseline,
              image: undefined,
              original: undefined,
              pages: [],
              xml: undefined,
            }
          : null,
      ),
    },
    { level: 1 },
  );
}
export function unpack(data: Uint8Array) {
  const z = readZip(data);
  const obj = (key: string) => JSON.parse(strFromU8(z[key + ".json"]));
  if (![1, 2].includes(obj("manifest").version)) throw Error("工程版本不兼容");
  const s: Score = obj("score"),
    base: Score | null = obj("corrections");
  check(s);
  if (z["sources/image"]) {
    const a = z["sources/image"];
    let str = "";
    for (let i = 0; i < a.length; i += 16384)
      str += String.fromCharCode(...a.subarray(i, i + 16384));
    s.image = btoa(str);
  }
  const file = z["sources/original.pdf"];
  if (file) {
    let a = "";
    for (let i = 0; i < file.length; i += 16384)
      a += String.fromCharCode(...file.subarray(i, i + 16384));
    s.original = btoa(a);
  }
  if (base) check(base);
  // Earlier Dolce projects only recorded the notation in the review prompt.
  if (s.engine === "Dolce" && s.issues.some(x => x.startsWith("简谱识别结果"))) {
    addPiano(s);
    if (base && s.pianoTrack != null && base.voices.length === 1) {
      base.xml = s.xml;
      addPiano(base);
    }
  }
  if (!s.pages.every((x) => x.startsWith("data:image/png;base64,")))
    throw Error("无效预览图");
  return { s, base: base ? { ...base, pages: s.pages, xml: s.xml } : null };
}
export function toMidi(s: Score) {
  const file = new Midi(),
    ticks = (n: number) => Math.round((n * file.header.ppq) / Q);
  file.header.tempos = s.tempo.map((a) => ({ ticks: ticks(a.t), bpm: a.b }));
  file.header.timeSignatures = [
    ...(s.meters?.length ? s.meters : [{ t: 0, value: s.meter }]).map((m) => ({
      ticks: ticks(m.t),
      timeSignature: m.value.split("/").map(Number),
    })),
  ];
  file.header.update();
  const ns = events(s);
  for (let [i, name] of s.voices.entries()) {
    const tr = file.addTrack();
    // midi-file reads and writes text as byte strings.
    tr.name = strFromU8(strToU8(name), true);
    tr.channel = i % 16;
    for (let n of ns.filter((a) => a.v === i))
      tr.addNote({
        midi: n.m,
        ticks: ticks(n.t),
        durationTicks: ticks(n.d),
        velocity: Math.min(1, n.g * 0.72),
      });
  }
  return file.toArray();
}
function distribute(s: Score, force: boolean) {
  if (
    s.voices.length > 2 ||
    (!force &&
      !s.voices.every((_, v) => {
        let seen = new Set();
        return s.notes.some(
          (n) => n.v === v && n.m && (seen.has(n.t) || !seen.add(n.t)),
        );
      }))
  )
    return;
  const original = s.notes;
  s.notes = [];
  const four = s.voices.length === 2;
  s.voices = four ? [...satb] : ["高声部", "低声部"];
  for (let v = 0; v < (four ? 2 : 1); v++) {
    const group = original.filter((a) => a.v === v);
    split(group, v * 2, v * 2 + 1);
    s.notes.push(...group);
  }
  s.issues.push("已按音高拆分共用谱表，单音暂按齐唱处理，请确认声部交叉和休止");
}
export function midi(data: Uint8Array, title: string, force = false) {
  const m = new Midi(data),
    s = empty(title),
    ticks = (t: number) => Math.round((t * Q) / m.header.ppq);
  s.voices = [];
  for (const tr of m.tracks.filter((tr) => tr.notes.length)) {
    let name = tr.name;
    try {
      name = new TextDecoder("utf-8", { fatal: true }).decode(strToU8(name, true));
    } catch {
      // Keep legacy single-byte track names.
    }
    const v = s.voices.push(name || "音轨 " + (s.voices.length + 1)) - 1;
    for (let n of tr.notes)
      s.notes.push({
        v,
        t: ticks(n.ticks),
        d: ticks(n.durationTicks),
        g: n.velocity / 0.72,
        m: n.midi,
      });
  }
  s.engine = "MIDI";
  s.issues.push("MIDI 五线谱按演奏时间重绘，请核对节奏与弱起");
  if (!m.header.tempos.length) s.issues.push("未识别速度，MIDI 暂用 120 BPM");
  if (!m.header.timeSignatures.length)
    s.issues.push("未读到拍号，暂按 4/4 划分小节");
  s.meters = m.header.timeSignatures.map((x) => ({
    t: ticks(x.ticks),
    value: x.timeSignature.join("/"),
  }));
  s.tempo = [{ t: 0, b: 120 }];
  for (let p of m.header.tempos) {
    let t = ticks(p.ticks);
    if (s.tempo.at(-1)!.t === t) s.tempo.pop();
    s.tempo.push({ t, b: p.bpm });
  }
  let end = ticks(m.durationTicks),
    pos = 0;
  while (pos < end) {
    const [n, d] = m.header.timeSignatures.findLast(
      (x) => ticks(x.ticks) <= pos,
    )?.timeSignature || [4, 4];
    if (!pos) s.meter = n + "/" + d;
    if (!(n > 0 && d > 0) || s.bars.length > 30000)
      throw Error("MIDI 拍号或长度异常");
    pos += Math.round((Q * 4 * n) / d);
    s.bars.push(pos);
  }
  distribute(s, force);
  check(s);
  return s;
}
const parse = (xml: string) =>
  new DOMParser().parseFromString(xml, "application/xml");
export function musicxml(data: Uint8Array, title: string, force = false, sourcePages?: number[]) {
  let xml: string;
  if (data[0] === 80 && data[1] === 75) {
    const z = readZip(data),
      root = parse(strFromU8(z["META-INF/container.xml"]))
        .querySelector("rootfile")
        ?.getAttribute("full-path");
    if (!root || !z[root]) throw Error("MXL 目录不完整");
    xml = strFromU8(z[root]);
  } else xml = strFromU8(data);
  const doc = parse(xml),
    s = empty(title);
  if (doc.documentElement.localName !== "score-partwise")
    throw Error("需要分谱格式的 MusicXML");
  s.xml = xml;
  s.engine = "MusicXML";
  s.meters = [];
  s.author = doc.querySelector("creator")?.textContent || "";
  s.title =
    doc.querySelector("work-title,movement-title")?.textContent || title;
  s.voices = [];
  const parts = Array.from(doc.querySelectorAll("score-partwise > part"));
  const staffCounts = parts.map((part) =>
    Math.max(1, ...Array.from(part.querySelectorAll("staves,staff"), (x) => +(x.textContent || 1))),
  );
  if (staffCounts.some((count) => count > 32)) throw Error("谱表过多");
  const sharedStaffVoices = staffCounts.reduce((sum, count) => sum + count, 0) === 2
    ? parts.map((part, i) => {
        const voices = Array.from({ length: staffCounts[i] }, () => new Set<string>());
        for (const note of part.querySelectorAll("measure > note")) {
          if (!note.querySelector("pitch") || !Number(note.querySelector("duration")?.textContent)) continue;
          const staff = Number(note.querySelector("staff")?.textContent || 1) - 1;
          voices[staff]?.add(note.querySelector("voice")?.textContent?.trim() || "");
        }
        return voices.map((ids) => [...ids].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
      })
    : undefined;
  if (sharedStaffVoices?.flat().every((ids) => ids.length === 2 && ids.every(Boolean))) {
    s.voices = [...satb];
    s.sharedStaffVoices = true;
  }
  const tempos = new Map<number, number>(),
    repeats = new Map<number, number>();
  let offset = 0;
  let pageIndex = 0;
  const measurePages: number[] = [];
  for (const [pi, part] of parts.entries()) {
    let div = 1,
      beats = 4,
      transpose = 0,
      g = 1,
      repeat = 0;
    const wedges = new Map<
      string,
      { from: number; level: number; up: boolean }
    >();
    const names =
      doc.querySelectorAll("score-part")[pi]?.querySelector("part-name")
        ?.textContent || "声部 " + (pi + 1);
    const staves = staffCounts[pi];
    if (!s.sharedStaffVoices) {
      for (let i = 0; i < staves; i++)
        s.voices.push(names + (staves > 1 ? " " + (i + 1) : ""));
    }
    for (const [mi, b] of Array.from(part.children).entries()) {
      if (!pi && sourcePages) {
        if (mi && b.querySelector('print[new-page="yes"]')) pageIndex++;
        measurePages.push(sourcePages[pageIndex]);
      }
      const start = s.bars[mi];
      if (start == null) throw Error("各分谱小节数不一致");
      let t = 0,
        previous = 0,
        extent = 0;
      for (let a of Array.from(b.children)) {
        const get = (k: string) => a.querySelector(k)?.textContent || "";
        if (a.localName === "attributes") {
          div = +get("divisions") || div;
          if (get("beats") && +get("beats") > 0 && +get("beat-type") > 0) {
            beats = (4 * +get("beats")) / +get("beat-type");
            if (!pi)
              s.meters.push({
                t: start,
                value: get("beats") + "/" + get("beat-type"),
              });
            if (!mi) s.meter = get("beats") + "/" + get("beat-type");
          }
          if (get("fifths") && !mi)
            s.key = signatureKeys[+get("fifths") + 7] || "";
          if (a.querySelector("transpose"))
            transpose = +get("chromatic") + 12 * +get("octave-change");
        }
        if (a.localName === "barline" && !pi) {
          const dir = a.querySelector("repeat")?.getAttribute("direction");
          if (dir === "forward") repeat = mi;
          if (dir === "backward") repeats.set(mi, repeat);
        }
        if (a.localName === "direction" || a.localName === "sound") {
          const sound = a.localName === "sound" ? a : a.querySelector("sound");
          const beat =
            (
              {
                whole: 4,
                half: 2,
                quarter: 1,
                eighth: 0.5,
                "16th": 0.25,
              } as Record<string, number>
            )[get("beat-unit")] || 1;
          const bpm =
            Number(sound?.getAttribute("tempo")) ||
            Number(get("per-minute")) *
              beat *
              (a.querySelector("beat-unit-dot") ? 1.5 : 1);
          if (bpm >= 10 && bpm <= 400)
            tempos.set(
              start + Math.round(((t + +get("offset")) * Q) / div),
              bpm,
            );
          const wedge = a.querySelector("wedge");
          if (wedge) {
            const no = wedge.getAttribute("number") || "1",
              kind = wedge.getAttribute("type");
            const at = start + Math.round(((t + +get("offset")) * Q) / div);
            if (kind === "crescendo" || kind === "diminuendo")
              wedges.set(no, { from: at, level: g, up: kind === "crescendo" });
            if (kind === "stop" && wedges.has(no)) {
              const { from, level, up } = wedges.get(no)!;
              const goal = Math.max(
                0.15,
                Math.min(1.35, level + (up ? 0.3 : -0.3)),
              );
              for (const n of s.notes)
                if (n.staff === pi && n.t >= from && n.t < at)
                  n.g = level + ((goal - level) * (n.t - from)) / (at - from);
              g = goal;
              wedges.delete(no);
            }
          }
          const dyn =
            a.querySelector("dynamics")?.firstElementChild?.localName || "";
          g =
            Number(sound?.getAttribute("dynamics")) / 100 ||
            (
              {
                pp: 0.34,
                p: 0.48,
                mp: 0.66,
                mf: 0.83,
                f: 1,
                ff: 1.17,
                fff: 1.3,
              } as Record<string, number>
            )[dyn] ||
            g;
        }
        const dur = +get("duration");
        if (a.localName === "backup") t -= dur;
        if (a.localName === "forward") t += dur;
        if (a.localName !== "note" || !dur) continue;
        const chord = !!a.querySelector("chord"),
          pt = chord ? previous : t;
        if (!chord) {
          previous = t;
          t += dur;
        }
        extent = Math.max(extent, t, pt + dur);
        const written = a.querySelector("rest,unpitched")
          ? 0
          : (+get("octave") + 1) * 12 +
            [0, 2, 4, 5, 7, 9, 11]["CDEFGAB".indexOf(get("step"))] +
            +get("alter");
        const staff = (+get("staff") || 1) - 1;
        const voice = s.sharedStaffVoices
          ? staff * 2 + Math.max(0, sharedStaffVoices![pi][staff]?.indexOf(get("voice").trim()) ?? -1)
          : staff;
        s.notes.push({
          v: offset + voice,
          ...(sourcePages && { pg: measurePages[mi] }),
          staff: pi,
          m: written ? written + transpose : 0,
          written,
          g,
          t: start + Math.round((pt * Q) / div),
          d: Math.round(((pt + dur) * Q) / div) - Math.round((pt * Q) / div),
          tie: !!a.querySelector("tie[type=start],tied[type=start]"),
        });
      }
      const d = Math.round((extent * Q) / div),
        expected = Math.round(beats * Q);
      if (!pi) s.bars.push(start + (d || expected));
      if (!pi && d > expected + 1)
        s.issues.push("第 " + (mi + 1) + " 小节超出拍号时值");
      if (d && Math.abs(d - (s.bars[mi + 1] - start)) > 1)
        s.issues.push(names + " 第 " + (mi + 1) + " 小节时值不齐");
    }
    offset += staves * (s.sharedStaffVoices ? 2 : 1);
  }
  if (!s.meters.some((m) => !m.t)) inferMeter(s);
  if (!tempos.has(0)) {
    const b = suggestTempo(
      Array.from(doc.querySelectorAll("direction words"))
        .map((m) => m.textContent)
        .join(" "),
    );
    tempos.set(0, b);
    s.tempoSource = "inferred";
    s.issues.push("未识别速度，建议 " + b + " BPM");
  } else s.tempoSource = "original";
  s.tempo = [...tempos].sort((a, b) => a[0] - b[0]).map(([t, b]) => ({ t, b }));
  if (doc.querySelector("ending,[dacapo],[dalsegno],[tocoda]"))
    s.issues.push("存在复杂跳转，暂按书写顺序，请核对");
  else
    for (let [end, from] of [...repeats].reverse()) {
      const l = s.bars[from],
        r = s.bars[end + 1],
        delta = r - l;
      s.notes = s.notes.flatMap((n) =>
        n.t < l
          ? [n]
          : n.t >= r
            ? [{ ...n, t: n.t + delta }]
            : [n, { ...n, t: n.t + delta }],
      );
      s.bars.splice(
        end + 2,
        s.bars.length,
        ...s.bars.slice(from + 1).map((t) => t + delta),
      );
      const tempo = s.tempo.findLast((p) => p.t <= l)!;
      s.tempo = [
        ...s.tempo.filter((a) => a.t < r),
        { t: r, b: tempo.b },
        ...s.tempo
          .filter((a) => a.t > l)
          .map((p) => ({ ...p, t: p.t + delta })),
      ];
    }
  if (!s.sharedStaffVoices) distribute(s, force);
  check(s);
  return s;
}
