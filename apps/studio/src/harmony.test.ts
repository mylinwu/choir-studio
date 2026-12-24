// @vitest-environment jsdom
import { expect, it } from "vitest";
import { Q, check, empty, type Score } from "./core";
import { addPiano } from "./harmony";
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
