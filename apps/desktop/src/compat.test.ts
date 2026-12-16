// @vitest-environment jsdom
import { it, expect } from "vitest";
import { empty, Q, check, turnPoint } from "./core";
import { variants } from "./sound";
import { inferMeter, blockers, suggestTempo } from "./inference";
import { pack, unpack, musicxml } from "./formats";
import { strToU8, zipSync, unzipSync } from "fflate";
it("钢琴不进人声训练，含伴奏版共 27 份", () => {
  const tracks = ["S", "A", "T", "B", "钢琴右", "钢琴左"];
  const list = variants(tracks, [true, true, true, true, true], [4, 5]);
  expect(list).toHaveLength(27);
  for (const x of list.slice(0, 13)) expect(x.gains.slice(4)).toEqual([0, 0]);
  expect(list.at(-1)?.gains).toEqual([0, 0, 0, 0, 1, 1]);
});
it("缺拍号、术语和严重错误", () => {
  const s = empty("弱起");
  s.bars = [0, Q, 4 * Q, 7 * Q];
  inferMeter(s);
  expect(s.meter).toBe("3/4");
  expect(suggestTempo("Allegro moderato")).toBe(112);
  expect(suggestTempo("")).toBe(96);
  expect(blockers(s).length).toBeGreaterThan(0);
});
it("附点速度换算、工程升级、隐去原谱", () => {
  const s = musicxml(
    strToU8(
      '<score-partwise><part id="p"><measure><direction><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>60</per-minute></metronome></direction><note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note></measure></part></score-partwise>',
    ),
    "测试",
  );
  expect(s.tempo[0].b).toBe(90);
  s.image = btoa("demo");
  expect(unpack(pack(s, s, true)).s.image).toBe(s.image);
  const parts = unzipSync(pack(s, s, false));
  expect(parts["sources/image"]).toBeUndefined();
  parts["manifest.json"] = strToU8('{"version":1}');
  expect(unpack(zipSync(parts)).s.notes).toEqual(s.notes);
  s.blocked = ["缺页"];
  expect(blockers(s)).toContain("缺页");
});
it("原谱旋转设置可保存并换算校对坐标", () => {
  const s = empty("旋转测试");
  s.bars = [0, Q, 4 * Q];
  s.notes = [{ t: 0, d: Q, m: 60, v: 0, g: 1, pg: 0, x: 0.2, y: 0.7 }];
  for (const r of [0, 90, 180, 270]) {
    s.imageRotation = r;
    check(s);
    expect(unpack(pack(s, s, false)).s.imageRotation).toBe(r);
  }
  expect(turnPoint(0.2, 0.7, 0)).toEqual({ x: 0.2, y: 0.7 });
  expect(turnPoint(0.2, 0.7, 90).x).toBeCloseTo(0.3);
  expect(turnPoint(0.2, 0.7, 90).y).toBeCloseTo(0.2);
  expect(turnPoint(0.2, 0.7, 180).x).toBeCloseTo(0.8);
  expect(turnPoint(0.2, 0.7, 180).y).toBeCloseTo(0.3);
  expect(turnPoint(0.2, 0.7, 270).x).toBeCloseTo(0.7);
  expect(turnPoint(0.2, 0.7, 270).y).toBeCloseTo(0.8);
  s.imageRotation = 45;
  expect(() => check(s)).toThrow();
});
