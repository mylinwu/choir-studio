// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { empty, Q } from "./core";
import { useLibrary } from "./library";
import { usePlayer } from "./player";

vi.mock("./library", async (original) => ({
  ...(await original()),
  job: async () => ({
    channels: [new Float32Array(1), new Float32Array(1)],
    pad: 0,
  }),
}));
afterEach(() => vi.unstubAllGlobals());
it("恢复段落并按音频时钟每两遍自动切换，最终保持缺声", async () => {
  setActivePinia(createPinia());
  let frame: FrameRequestCallback;
  let now = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const node = { connect: vi.fn(), disconnect: vi.fn() };
  vi.stubGlobal(
    "AudioContext",
    class {
      get currentTime() {
        return now;
      }
      async resume() {}
      createBuffer() {
        return { getChannelData: () => new Float32Array(1) };
      }
      createBufferSource() {
        return { ...node, start: vi.fn(), stop: vi.fn() };
      }
      createGain() {
        return { ...node, gain: { setTargetAtTime: vi.fn() } };
      }
      createDynamicsCompressor() {
        return { ...node, threshold: {}, ratio: {} };
      }
    },
  );
  const lib = useLibrary();
  const player = usePlayer(lib);
  lib.current = "test";
  lib.score = {
    ...empty("跟练"),
    voices: ["S", "A"],
    tempo: [{ t: 0, b: 120 }],
    bars: [0, Q, 2 * Q, 3 * Q],
  };
  await nextTick();
  await player.rehearse(
    { name: "进入", from: 2, to: 2, speed: 50, voice: 1, hint: "" },
    true,
  );
  expect(player.tick.value).toBe(Q);
  expect(player.vol.value).toEqual([20, 100]);
  expect(player.config.speed).toBe(50);
  lib.score = { ...lib.score!, sections: [] };
  await nextTick();
  expect(player.playing.value).toBe(true);
  player.prepareExport();
  player.exportFrom.value = 1;
  await nextTick();
  expect(player.from.value).toBe(2);
  now = 1.05;
  frame!(now);
  await player.play();
  now = 5;
  await player.play();
  now = 6.05;
  frame!(now);
  expect(player.vol.value).toEqual([100, 100]);
  expect(player.mute.value).toEqual([false, false]);
  now = 8.05;
  frame!(now);
  expect(player.mute.value).toEqual([false, true]);
  expect(player.automatic.value).toBe(false);
  expect(player.loop.value).toBe(true);
  player.stop();
});
