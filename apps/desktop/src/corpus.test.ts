// @vitest-environment jsdom
import fs from "node:fs";
import { expect, it } from "vitest";
import { musicxml } from "./formats";
const root = "../../tests/corpus/";
const path = root + "reference.json";
const data = fs.existsSync(path)
  ? Object.entries(JSON.parse(fs.readFileSync(path, "utf8")))
  : [];
for (const [label, from, to] of [
  ["开发", 0, 20],
  ["保留", 20, 30],
] as const) {
  it.skipIf(!data.length)(
    label + "组真实 MXL 导入结果核对",
    () => {
      let total = 0,
        wrong = 0;
      for (const [key, ref] of data.slice(from, to)) {
        const s = musicxml(fs.readFileSync(root + key), key);
        const notes = s.notes
          .filter((n) => n.m)
          .map((n) => [n.v, n.t, n.d, n.m]);
        const expected = ref as number[][];
        const miss =
          notes.filter((n, i) => String(n) !== String(expected[i])).length +
          Math.max(0, expected.length - notes.length);
        if (miss) console.log(key, miss, s.issues.slice(0, 2));
        wrong += miss;
        total += expected.length;
      }
      console.log(label, total, wrong);
      expect(wrong).toBe(0);
      expect(data).toHaveLength(30);
    },
    30000,
  );
}
