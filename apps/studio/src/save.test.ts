// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { invoke } from "@tauri-apps/api/core";
import { useLibrary } from "./library";
import { empty, Q } from "./core";
import { pack, unpack } from "./formats";

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original()),
  isTauri: () => true,
  invoke: vi.fn(),
}));
vi.mock("./logging", () => ({ reportError: vi.fn(), writeLog: vi.fn() }));

it("保存失败保留工程，重试后合并连续修改，关闭前写入最新版本", async () => {
  setActivePinia(createPinia());
  class SaveWorker {
    onmessage!: (e: { data: { value: string } }) => void;
    terminate() {}
    postMessage({ s, base }: any) {
      this.onmessage({
        data: { value: btoa(String.fromCharCode(...pack(s, base))) },
      });
    }
  }
  vi.stubGlobal("Worker", SaveWorker);
  const lib = useLibrary();
  const score = {
    ...empty("测试"),
    bars: [0, Q],
    notes: [{ v: 0, t: 0, m: 60, d: Q, g: 1 }],
  };
  const file = new File([], "test.choir");
  file.arrayBuffer = async () => pack(score).slice().buffer;
  const call = vi.mocked(invoke);
  call.mockRejectedValue(Error("磁盘已满"));
  await lib.importFile(file);
  expect(lib.message).not.toContain("已导入");
  expect(lib.saveError).toContain("磁盘已满");
  expect(await lib.close()).toBe(false);
  const id = lib.current;
  call.mockReset().mockResolvedValue("");
  expect(await lib.flush()).toBe(true);
  expect(lib.saveError).toBe("");
  for (const m of [61, 62, 63])
    lib.edit({ ...score, notes: [{ ...score.notes[0], m }] });
  expect(await lib.close()).toBe(true);
  expect(call).toHaveBeenCalledTimes(2);
  const args = call.mock.calls[1][1] as Record<string, string>;
  expect(args.key).toBe(id);
  expect(JSON.parse(args.index).items.map((x: any) => x.id)).toEqual([id]);
  expect(
    unpack(Uint8Array.from(atob(args.value), (c) => c.charCodeAt(0))).s.notes[0]
      .m,
  ).toBe(63);
  vi.unstubAllGlobals();
});
