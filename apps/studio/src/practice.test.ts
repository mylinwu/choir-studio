// @vitest-environment jsdom
import { expect, it } from "vitest";
import { empty, check, events, Q, type Score } from "./core";
import { strToU8, zipSync } from "fflate";
import { assess } from "./inference";
import { musicxml, pack, unpack } from "./formats";
import {
  audio,
  exportVariants,
  excerpt,
  estimateExport,
  variants,
  R,
} from "./sound";

const s: Score = {
  ...empty("弱起与延音"),
  voices: ["旋律"],
  bars: [0, Q, 4 * Q, 7 * Q],
  tempo: [
    { t: 0, b: 90 },
    { t: Q, b: 60 },
    { t: 4 * Q, b: 120 },
  ],
  meters: [{ t: Q, value: "3/4" }],
  notes: [
    { v: 0, t: 0, d: Q, m: 55, g: 1, tie: true },
    { v: 0, t: Q, d: Q, m: 55, g: 1 },
    { v: 0, t: 3 * Q, d: 2 * Q, m: 60, g: 1 },
  ],
};
it("单声部不生成静音或重复组合，有伴奏时保留仅伴奏", () => {
  const all = [true, true, true, true, true];
  expect(variants(s.voices, [false, false, false, true])).toEqual([]);
  expect(variants(s.voices, all)).toHaveLength(1);
  expect(variants(["旋律", "钢琴"], all, [1]).map((f) => f.gains)).toEqual([
    [1, 0],
    [1, 0.4],
    [0, 1],
  ]);
});
it("选段内休止的独立声部不输出静音文件", () => {
  const list = exportVariants({ ...s, voices: ["S", "A"] }, [true, true], {
    shift: 0,
    expression: true,
  });
  expect(list.map((f) => f.gains)).toEqual([[1, 0]]);
});
it("延音沿用起音力度，零力度的起音不会生成静音文件", () => {
  const tied = { ...s, notes: [{ ...s.notes[0], g: 0 }, s.notes[1]] };
  expect(exportVariants(tied, [true], { shift: 0, expression: true })).toEqual([]);
  expect(exportVariants(tied, [true], { shift: 0, expression: false })).toHaveLength(1);
});
it("截取跨界延音，恢复变拍和变速，预备拍和尾音计入 WAV 体积", () => {
  const part = excerpt(s, 2, 2);
  check(part);
  expect(part.notes.map((n) => [n.t, n.d])).toEqual([
    [0, Q],
    [2 * Q, Q],
  ]);
  expect(part.tempo).toEqual([{ t: 0, b: 60 }]);
  expect(part.meter).toBe("3/4");
  const settings = {
    speed: 100,
    count: true,
    click: false,
    expression: true,
    shift: 0,
    tone: "持续音",
  };
  const { tracks, pad } = audio(part, settings, new Int16Array());
  expect(pad).toBe(3);
  expect(tracks[0].length).toBe(7 * R);
  expect(estimateExport(part, settings, 1, "wav", 192).mib).toBe(
    ((7 * R * 2 + 44) / 1048576).toFixed(1),
  );
  expect(() => excerpt(s, 0, 1)).toThrow();
});
it("自然演奏默认连奏，遇休止收音，关闭后恢复原起音和尾音", () => {
  const note = { v: 0, t: 0, d: Q, m: 42, g: 1 };
  const score = {
    ...s,
    tempo: [{ t: 0, b: 60 }],
    notes: [note, { ...note, t: Q, m: 45 }, { ...note, t: 2 * Q }],
  };
  // Only the first pitch sounds, so its release can be measured in isolation.
  const bank = new Int16Array(16 * R).fill(16384, 0, 8 * R);
  const settings = {
    speed: 100, shift: 0, tone: "柔和钢琴", pianoReverb: 0,
    expression: true, count: false, click: false,
  };
  const [natural] = audio(score, settings, bank).tracks;
  const [original] = audio(score, { ...settings, naturalPiano: false }, bank).tracks;
  expect(natural[70]).toBeLessThan(original[70]);
  expect(natural[R + 4410]).toBeGreaterThan(0);
  expect(original[R + 4410]).toBe(0);
  expect(natural[3 * R + 4410]).toBe(0);
  for (const offset of [-1, 1]) {
    score.notes[1].t = Q + offset;
    const [rounded] = audio(score, settings, bank).tracks;
    expect(rounded[R + 4410]).toBeGreaterThan(0);
  }
  score.notes[1].t = Q;
  score.notes[1].d = Q / 16;
  const [short] = audio(score, settings, bank).tracks;
  expect(short[R + 4410]).toBe(0);
});
it("不附原稿也能分享段落，拒绝越界段落", () => {
  const section = {
    name: "进入",
    from: 2,
    to: 3,
    speed: 80,
    voice: 0,
    hint: "听低音",
  };
  const score = { ...s, sections: [section] };
  expect(unpack(pack(score, s, false)).s.sections).toEqual([section]);
  expect(() => check({ ...s, sections: [{ ...section, to: 4 }] })).toThrow();
});

it("自制 MXL 校验弱起、反复、跨页延音、四部和双钢琴轨", () => {
  const names = ["S", "A", "T", "B", "Piano R", "Piano L"];
  const pitches = ["G4", "E4", "C4", "G3", "C5", "C3"];
  const expected = [67, 64, 60, 55, 72, 48];
  const parts = pitches.map(([step, octave], i) => {
    const note = (tie: string) =>
      `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration>${tie}</note>`;
    return `<part id="P${i}">
      <measure number="0" implicit="yes">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        ${note("")}
      </measure>
      <measure number="1">
        <barline location="left"><repeat direction="forward"/></barline>
        <note><rest/><duration>3</duration></note>${note('<tie type="start"/>')}
      </measure>
      <measure number="2"><print new-page="yes"/>
        ${note('<tie type="stop"/>')}<note><rest/><duration>3</duration></note>
        <barline location="right"><repeat direction="backward"/></barline>
      </measure>
    </part>`;
  });
  const list = names
    .map(
      (name, i) =>
        `<score-part id="P${i}"><part-name>${name}</part-name></score-part>`,
    )
    .join("");
  const data = zipSync({
    "META-INF/container.xml": strToU8(
      '<container><rootfile full-path="score.xml"/></container>',
    ),
    "score.xml": strToU8(
      `<score-partwise><part-list>${list}</part-list>${parts.join("")}</score-partwise>`,
    ),
  });
  const score = musicxml(data, "多声部", false, [0, 2]);
  assess(score);
  expect(score.accompaniment).toEqual([4, 5]);
  expect(score.bars.map((t) => t / Q)).toEqual([0, 1, 5, 9, 13, 17]);
  expect(
    score.notes
      .filter((n) => n.v === 0 && n.m)
      .sort((a, b) => a.t - b.t)
      .map((n) => n.pg),
  ).toEqual([0, 0, 2, 0, 2]);
  for (const [i, pitch] of expected.entries()) {
    expect(
      events(score)
        .filter((n) => n.v === i)
        .map((n) => [n.m, n.t / Q, n.d / Q]),
    ).toEqual([
      [pitch, 0, 1],
      [pitch, 4, 2],
      [pitch, 12, 2],
    ]);
  }
});

it("音轨音色保存在工程并校验无效值", () => {
  const score = { ...s, trackTones: ["长笛"] };
  expect(unpack(pack(score)).s.trackTones).toEqual(["长笛"]);
  const sparse: string[] = [];
  sparse[1] = "长笛";
  const normalized = Array.from({ length: 2 }, (_, i) => sparse[i] || "");
  expect(unpack(pack({ ...s, voices: ["旋律", "伴奏"], trackTones: normalized })).s.trackTones).toEqual(["", "长笛"]);
  expect(() => check({ ...s, trackTones: ["长笛", "短笛"] })).toThrow("无效音轨音色");
});

it("音轨可独立选长笛，默认音色不影响其他音轨", () => {
  const note = { v: 0, t: 0, d: Q / 4, m: 69, g: 1 };
  const score = { ...s, voices: ["长笛", "持续音"], bars: [0, Q], tempo: [{ t: 0, b: 120 }], notes: [note, { ...note, v: 1 }] };
  const settings = { speed: 100, shift: 0, tone: "持续音", trackTones: ["长笛", ""], expression: true, count: false, click: false, pianoReverb: 0 };
  const bank = new Int16Array(16 * R);
  const [flute, sustained] = audio(score, settings, bank).tracks;
  expect(flute[10000]).not.toBe(0);
  expect(flute[10000]).not.toBe(sustained[10000]);
  expect(audio(score, { ...settings, trackTones: ["", ""] }, bank).tracks[1][10000]).toBe(sustained[10000]);
  const withPiano = { ...score, pianoTrack: 1 };
  expect(audio(withPiano, { ...settings, trackTones: ["长笛", "持续音"] }, bank).tracks[1][10000]).toBe(sustained[10000]);
});
