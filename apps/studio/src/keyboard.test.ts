import { expect, it } from "vitest";
import { empty } from "./core";
import { keyboardTimeline } from "./keyboard";

it("移调后按音符起止高亮，回跳时保留延音和同键双色", () => {
  const score = empty("合奏");
  score.voices = ["主旋律", "钢琴"];
  score.accompaniment = [1];
  score.notes = [
    { t: 4, d: 2, m: 60, v: 1, g: 1 },
    { t: 0, d: 8, m: 60, v: 0, g: 1 },
    { t: 0, d: 8, m: 48, v: 1, g: 1 },
    { t: 0, d: 8, m: 0, v: 1, g: 1 },
  ];
  const { keys, active } = keyboardTimeline(score, 1);
  expect(keys).toContain(49);
  expect(active(8, [true, true], true).size).toBe(0);
  expect(active(4, [true, true], true)).toEqual(
    new Map([
      [61, "both"],
      [49, "backing"],
    ]),
  );
  expect(active(6, [true, true], true).get(61)).toBe("melody");
  expect(active(4, [false, true], true).get(61)).toBe("backing");
  expect(score.notes[0].m).toBe(60);
});
