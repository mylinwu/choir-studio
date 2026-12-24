// @vitest-environment jsdom
import { expect, it } from "vitest";
import { Q, check, empty, type Score } from "./core";
import { notation, withPiano } from "./notation";
import { useEditor } from "./composables/useEditor";
import { addPiano, arrangePiano } from "./harmony";
import { midi, pack, toMidi, unpack } from "./formats";
import { variants } from "./sound";

function melody(pitches: number[], beats = 4): Score {
  const score = empty("旋律");
  score.key = "C";
  score.voices = ["主旋律"];
  score.bars = Array.from(
    { length: pitches.length + 1 },
    (_, i) => i * beats * Q,
  );
  score.notes = pitches.map((m, i) => ({
    t: score.bars[i],
    m,
    d: beats * Q,
    g: 1,
    v: 0,
  }));
  return score;
}

it("强拍低音、弱拍和弦，属和弦回主和弦，主旋律保留", () => {
  const score = melody([60, 65, 71, 72]);
  const original = structuredClone(score.notes);
  addPiano(score);
  addPiano(score);
  check(score);
  expect(score.notes.filter((n) => n.v === 0)).toEqual(original);
  const pitches = (beat: number) =>
    score.notes.filter((n) => n.v === 1 && n.t === beat * Q).map((n) => n.m);
  expect(pitches(0)).toEqual([36]);
  expect(pitches(1)).toEqual([55, 52, 48]);
  expect(pitches(2)).toEqual([43]);
  expect(pitches(4)).toEqual([41]);
  expect(pitches(8)).toEqual([43]);
  expect(pitches(12)).toEqual([55, 52, 48, 36]);
  expect(score.accompaniment).toEqual([1]);
  const minus = variants(score.voices, [false, false, false, true], [1]);
  expect(minus[0].gains).toEqual([0, 1]);
  expect(unpack(pack(score, score)).s).toEqual(score);
  expect(midi(toMidi(score), "导出").voices).toEqual(score.voices);
  expect(
    variants(
      score.voices,
      [true, false, false, false, true],
      score.accompaniment,
    ).map((x) => x.gains),
  ).toEqual([
    [1, 0],
    [1, 0.4],
    [0, 1],
  ]);
});

it("变拍、整小节休止及关系小调收尾", () => {
  const score = melody([62, 0, 64, 69], 3);
  score.meter = "3/4";
  score.meters = [
    { t: 0, value: "3/4" },
    { t: 6 * Q, value: "6/8" },
  ];
  addPiano(score);
  const backing = score.notes.filter((n) => n.v === 1);
  expect([...new Set(backing.map((n) => n.t / Q))]).toEqual([
    0, 1, 2, 6, 7.5, 9,
  ]);
  expect(backing.slice(-4).map((n) => n.m)).toEqual([57, 52, 48, 45]);
  check(score);
});

it("升号调弱起限制在实际小节内", () => {
  const score = melody([67, 67]);
  score.key = "G";
  score.bars[1] = Q / 2;
  score.notes[0].d = Q / 2;
  score.notes[1].t = Q / 2;
  score.bars[2] = 4.5 * Q;
  addPiano(score);
  check(score);
  expect(
    score.notes.filter((n) => n.v && !n.t).every((n) => n.d === Q / 2),
  ).toBe(true);
  expect(score.notes.at(-1)?.m).toBe(43);
});

it("已有多声部、同轨重叠或已有伴奏时跳过", () => {
  const score = melody([60, 64]);
  score.notes[1].t = 0;
  addPiano(score);
  expect(score.voices).toHaveLength(1);
  score.notes[1].t = 4 * Q;
  score.voices.push("二声部");
  addPiano(score);
  expect(score.notes).toHaveLength(2);
});

it("旧版 Dolce 简谱工程及原始校对版本只补一次伴奏", () => {
  const score = melody([65, 60]);
  score.engine = "Dolce";
  score.issues = ["简谱识别结果请对照原谱核对每页首末小节、调号、节奏和声部"];
  const { s, base } = unpack(pack(score, score));
  expect(s.pianoTrack).toBe(1);
  expect(base?.notes).toEqual(s.notes);
  expect(unpack(pack(s, base)).s.notes).toEqual(s.notes);
});

it("八种风格只替换伴奏，切换后支持工程回读，整小节休止不发音", () => {
  const score = melody([60, 0, 67, 72]);
  const original = structuredClone(score.notes);
  addPiano(score);
  for (const style of [
    "classic",
    "arpeggio",
    "alberti",
    "wide",
    "triplet",
    "wave",
    "ballad",
    "jazz",
  ] as const) {
    const notes = arrangePiano(score, style)!;
    const next = { ...score, notes, pianoStyle: style };
    check(next);
    expect(notes.filter((n) => !n.v)).toEqual(original);
    expect(notes.some((n) => n.v && n.t >= 4 * Q && n.t < 8 * Q)).toBe(false);
    const first = notes.filter((n) => n.v && n.t < 4 * Q);
    const starts = [...new Set(first.map((n) => n.t / Q))];
    if (style === "classic") expect(starts).toEqual([0, 1, 2, 3]);
    if (style === "ballad")
      expect(first.every((n) => n.d === 4 * Q)).toBe(true);
    if (style === "arpeggio")
      expect(first.map((n) => n.t / Q)).toEqual([
        0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5,
      ]);
    if (style === "triplet") expect(first).toHaveLength(12);
    if (style === "jazz")
      expect(first.filter((n) => n.t === Q / 2).map((n) => n.m)).toEqual([
        59, 55, 52, 48,
      ]);
    expect(unpack(pack(next, score)).s).toEqual(next);
  }
});

it("加入伴奏分谱保留调号和歌词，两个分谱 ID 各自对应", () => {
  const s = melody([60, 67]);
  s.xml =
    '<score-partwise><part-list><score-part id="P1"/></part-list><part id="P1"><measure><attributes><key><fifths>2</fifths></key></attributes><note><lyric><text>春</text></lyric></note></measure></part></score-partwise>';
  addPiano(s);
  const lib = {
    score: s,
    edit(next: Score) {
      this.score = next;
    },
  };
  const editor = useEditor(
    lib as Parameters<typeof useEditor>[0],
    {} as Parameters<typeof useEditor>[1],
  );
  editor.change(s.notes.map((n) => (n.v ? n : { ...n, m: 65 })));
  editor.setMeter("2/2");
  editor.back();
  expect(lib.score.revised).toBeFalsy();
  expect(lib.score.meter).toBe("2/2");
  editor.switchStyle("classic");
  expect(lib.score.notes.find((n) => n.v === 1)?.d).toBe(2 * Q);
  expect(editor.canUndoStyle.value).toBe(true);
  const combined = withPiano(lib.score);
  expect(combined.startsWith("<?xml")).toBe(true);
  const xml = new DOMParser().parseFromString(combined, "application/xml");
  expect(xml.querySelector("lyric text")?.textContent).toBe("春");
  expect(xml.querySelector("key fifths")?.textContent).toBe("2");
  expect(xml.querySelector("time beats")?.textContent).toBe("2");
  expect(xml.querySelector("time beat-type")?.textContent).toBe("2");
  for (const selector of ["score-part", "part"])
    expect(Array.from(xml.querySelectorAll(selector), (n) => n.id)).toEqual([
      "P1",
      "ChoirPiano",
    ]);
});

it("半小节从主和弦转到属和弦，再回到主和弦", () => {
  const score = melody([60, 72]);
  score.notes[0].d = 2 * Q;
  score.notes.splice(1, 0, { ...score.notes[0], t: 2 * Q, m: 71 });
  addPiano(score);
  const notes = arrangePiano(score, "ballad")!;
  expect(notes.filter((n) => n.v && n.m < 48).map((n) => n.m)).toEqual([
    36, 43, 36,
  ]);
});

it("三连分解每拍有一组完整的三连音标记", () => {
  const score = melody([60, 72]);
  addPiano(score);
  score.pianoStyle = "triplet";
  score.notes = arrangePiano(score, "triplet")!;
  const xml = new DOMParser().parseFromString(
    notation(score, 1),
    "application/xml",
  );
  expect(xml.querySelectorAll("time-modification")).toHaveLength(12);
  expect(xml.querySelectorAll('tuplet[type="start"]')).toHaveLength(4);
  expect(xml.querySelectorAll('tuplet[type="stop"]')).toHaveLength(4);
});

it("阿尔贝蒂低音在 A 小调保留小三度", () => {
  const score = melody([69, 69]);
  addPiano(score);
  const notes = arrangePiano(score, "alberti")!;
  expect(
    notes
      .filter((n) => n.v)
      .slice(0, 4)
      .map((n) => n.m),
  ).toEqual([45, 52, 48, 52]);
});

it("删除首音后的休止符只开启一组三连音，截断的弱起不产生孤立终点", () => {
  const s = melody([60, 72]);
  addPiano(s);
  s.pianoStyle = "triplet";
  s.notes = arrangePiano(s, "triplet")!.filter((n) => !n.v || n.t !== 0);
  const parse = () =>
    new DOMParser().parseFromString(notation(s, 1), "application/xml");
  const xml = parse();
  expect(xml.querySelectorAll('tuplet[type="start"]')).toHaveLength(4);
  expect(xml.querySelectorAll('tuplet[type="stop"]')).toHaveLength(4);
  s.bars = [0, Q / 2, 4.5 * Q];
  s.notes[0].d = Q / 2;
  s.notes[1].t = Q / 2;
  s.notes = arrangePiano(s, "triplet")!;
  expect(parse().querySelectorAll("tuplet")).toHaveLength(0);
});
