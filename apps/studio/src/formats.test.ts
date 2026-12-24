// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { xml as generate } from "./fixtures";
import { musicxml, midi, toMidi, pack, unpack } from "./formats";
import { events, split, empty, timeline, Q, check } from "./core";
import { audio, variants, mix, wav } from "./sound";
import { strToU8, zipSync } from "fflate";
describe("音乐交换及离线音频", () => {
  for (let i = 0; i < 30; i++)
    it("结构化测试 " + i, () => {
      const f = generate(i);
      const raw = strToU8(f.xml);
      const z = zipSync({
        "META-INF/container.xml": strToU8(
          '<container><rootfile full-path="voice.xml"/></container>',
        ),
        "voice.xml": raw,
      });
      const s = musicxml(i % 2 ? raw : z, "练习");
      expect(s.notes.map((n) => [n.v, n.t, n.m, n.d])).toEqual(f.expected);
      expect(unpack(pack(s, s)).s).toEqual(s);
      expect(midi(toMidi(s), "练习").notes.map((n) => [n.t, n.m, n.d])).toEqual(
        s.notes.filter((n) => n.m).map((n) => [n.t, n.m, n.d]),
      );
    });
  it("延音、移调、变速、休止、分轨对齐及导出组合", () => {
    const s = empty("测试");
    s.bars = [0, Q * 4, Q * 8];
    s.tempo = [
      { t: 0, b: 120 },
      { t: Q * 4, b: 60 },
    ];
    s.notes = [
      { t: Q * 3, d: Q, m: 60, v: 0, g: 1, tie: true },
      { t: Q * 4, d: Q, m: 60, v: 0, g: 1 },
    ];
    expect(events(s)).toHaveLength(1);
    expect(timeline(s).total).toBe(6);
    expect(timeline(s, 50).total).toBe(12);
    const { tracks } = audio(
      s,
      {
        speed: 100,
        shift: 12,
        count: false,
        expression: true,
        click: false,
        tone: "持续音",
      },
      new Int16Array(),
    );
    expect(tracks.every((t) => t.length === 7 * 44100)).toBe(true);
    expect(tracks[0].slice(0, 66150).every((n) => n === 0)).toBe(true);
    expect(
      tracks[0]
        .slice(66150, 110250)
        .filter((n, i, a) => i && n >= 0 && a[i - 1] < 0).length,
    ).toBeCloseTo(523, -1);
    expect(variants(s.voices, [true, true, true, true])).toHaveLength(13);
    expect(wav(mix(tracks, [1, 0, 0, 0])).length).toBe(44 + 7 * 88200);
  });
  it("同音与长音", () => {
    const n = [
      { t: 0, m: 60, d: 2, v: 0, g: 1 },
      { t: 0, m: 48, d: 4, v: 0, g: 1 },
      { t: 2, m: 62, d: 2, v: 0, g: 1 },
      { t: 4, m: 60, d: 2, v: 0, g: 1 },
    ];
    expect(split(n, 2, 3)).toBe(true);
    expect(n.map((a) => a.v)).toEqual([2, 3, 2, 2, 3]);
  });
  it.each([false, true])("保留双谱表 SATB 声部与交叉音高（分谱 %s）", (separateParts) => {
    const note = (step: string, octave: number, duration: number, voice: number, staff: number) =>
      `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><staff>${staff}</staff></note>`;
    const rewind = '<backup><duration>4</duration></backup>';
    const meter = '<divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>';
    const top = note('C', 4, 2, 1, 1) + note('G', 4, 2, 1, 1) + rewind + note('E', 4, 4, 2, 1);
    const staff = separateParts ? 1 : 2;
    const bottom = note('E', 3, 2, 1, staff) +
      `<note><rest/><duration>2</duration><voice>1</voice><staff>${staff}</staff></note>` +
      rewind + note('C', 3, 4, 2, staff);
    const xml = separateParts
      ? `<part id="P1"><measure><attributes>${meter}</attributes>${top}</measure></part><part id="P2"><measure><attributes>${meter}</attributes>${bottom}</measure></part>`
      : `<part id="P1"><measure><attributes>${meter}<staves>2</staves></attributes>${top}${rewind}${bottom}</measure></part>`;
    const data = strToU8(`<score-partwise>${xml}</score-partwise>`);
    const s = musicxml(data, "双谱表合唱", true);
    expect(s.voices).toEqual(["女高音", "女低音", "男高音", "男低音"]);
    expect(s.issues.join()).not.toContain("按音高拆分");
    expect(s.sharedStaffVoices).toBe(true);
    const restored = unpack(pack(s)).s;
    expect(restored.voices.map((_, i) => events(restored).filter((n) => n.v === i).map((n) => [n.m, n.t / Q, n.d / Q]))).toEqual([
      [[60, 0, 2], [67, 2, 2]],
      [[64, 0, 4]],
      [[52, 0, 2]],
      [[48, 0, 4]],
    ]);
  });
  it("损坏的工程不应生成音频", () => expect(() => check(empty(""))).toThrow());
});

it("简谱节奏 X 保留时值且不产生低音 C", () => {
  const score = musicxml(strToU8(`<score-partwise><part><measure>
    <attributes><divisions>1</divisions></attributes>
    <note><unpitched/><duration>1</duration></note>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>
  </measure></part></score-partwise>`), "节奏");
  expect(score.notes.map(n => [n.t, n.m])).toEqual([[0, 0], [Q, 60]]);
});

it("扫描谱跟随原谱翻页，跳过未识别的页", () => {
  const note = "<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>";
  const data = strToU8(`<score-partwise><part>
    <measure>${note}</measure>
    <measure><print new-page="yes"/>${note}</measure>
  </part></score-partwise>`);
  const score = musicxml(data, "翻页", false, [0, 2]);
  expect(unpack(pack(score, score)).s.notes.map(n => n.pg)).toEqual([0, 2]);
});
