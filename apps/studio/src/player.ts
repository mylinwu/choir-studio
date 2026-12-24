import { computed, ref, reactive, watch } from "vue";
import { bar, timeline, type Score } from "./core";
import { useLibrary, job, output } from "./library";
import { R, variants } from "./sound";
const clean = (s: Score) => ({
  ...s,
  pages: [],
  xml: undefined,
  original: undefined,
  image: undefined,
});
export function usePlayer(lib: ReturnType<typeof useLibrary>) {
  const config = reactive({
    keep: false,
    speed: 100,
    shift: 0,
    tone: "柔和钢琴",
    expression: true,
    pianoReverb: 30,
    count: false,
    click: false,
  });
  const playing = ref(false),
    loading = ref(false),
    tick = ref(0),
    solo = ref(-1),
    vol = ref<number[]>([]),
    mute = ref<boolean[]>([]),
    loop = ref(false),
    from = ref(1),
    to = ref(1);
  const time = computed(() =>
    lib.score ? timeline(lib.score, config.speed) : null,
  );
  const current = computed(() => (lib.score ? bar(lib.score, tick.value) : 1));
  let ctx: AudioContext,
    pcm: AudioBuffer[] = [],
    gains: GainNode[] = [],
    sources: AudioBufferSourceNode[] = [],
    pad = 0,
    origin = 0,
    scheduledStart = 0,
    raf = 0,
    task: AbortController | undefined;
  let limiter: DynamicsCompressorNode | undefined;
  function apply() {
    gains.forEach((g, i) =>
      g.gain.setTargetAtTime(
        i === vol.value.length
          ? 0.65
          : mute.value[i] ||
              (solo.value >= 0 &&
                i !== solo.value &&
                !(config.keep && lib.score?.accompaniment?.includes(i)))
            ? 0
            : vol.value[i] /
              100 /
              Math.sqrt(solo.value < 0 ? vol.value.length : 1),
        ctx.currentTime,
        0.012,
      ),
    );
  }
  watch([vol, mute, solo, () => config.keep], apply, { deep: true });
  function stop() {
    task?.abort();
    task = undefined;
    loading.value = false;
    cancelAnimationFrame(raf);
    for (let a of sources) {
      a.stop();
      a.disconnect();
    }
    for (let a of gains) a.disconnect();
    limiter?.disconnect();
    sources = [];
    gains = [];
    playing.value = false;
  }
  function invalidate() {
    stop();
    pcm = [];
  }
  function remember(key: string) {
    if (key)
      localStorage.setItem(
        "practice-" + key,
        JSON.stringify({
          speed: config.speed,
          pianoReverb: config.pianoReverb,
          shift: config.shift,
          vol: vol.value,
          mute: mute.value,
          solo: solo.value,
          tick: tick.value,
        }),
      );
  }
  window.addEventListener("pagehide", () => remember(lib.current));
  watch(
    () => lib.current,
    (id, old) => {
      remember(old);
      invalidate();
      config.speed = 100;
      config.pianoReverb = 30;
      config.shift = 0;
      loop.value = false;
      solo.value = -1;
      from.value = 1;
      to.value = (lib.score?.bars.length ?? 2) - 1;
      tick.value = 0;
      vol.value =
        lib.score?.voices.map((_, i) =>
          lib.score?.accompaniment?.includes(i) ? 40 : 100,
        ) ?? [];
      mute.value = vol.value.map(() => false);
      if (id && lib.score) {
        const saved = JSON.parse(
          localStorage.getItem("practice-" + id) || "null",
        );
        if (
          lib.score.pianoTrack === 1 &&
          saved?.vol?.length === 1 &&
          saved.mute?.length === 1
        ) {
          saved.vol.push(40);
          saved.mute.push(false);
        }
        if (saved && saved.vol?.length === vol.value.length) {
          config.speed = saved.speed;
          config.pianoReverb = saved.pianoReverb ?? 30;
          config.shift = saved.shift;
          vol.value = saved.vol;
          mute.value = saved.mute;
          solo.value = saved.solo;
          tick.value = Math.min(saved.tick, lib.score.bars.at(-1)!);
        }
      }
    },
    { flush: "post" },
  );
  watch(
    [() => lib.score, () => lib.current],
    ([score, id], [previous, previousId]) => {
      const resume =
        id === previousId &&
        score?.pianoTrack != null &&
        score.notes !== previous?.notes &&
        (playing.value || loading.value);
      invalidate();
      if (resume) void play();
      while (vol.value.length < (lib.score?.voices.length || 0)) {
        vol.value.push(100);
        mute.value.push(false);
      }
    },
  );
  watch(config, () => {
    const resume = playing.value || loading.value;
    invalidate();
    if (resume) play();
  });
  function frame() {
    if (!playing.value || !lib.score || !time.value) return;
    const s = lib.score,
      tl = time.value;
    // Web Audio schedules the sources slightly ahead. Keep the cursor still
    // during that lead-in, including when another style is selected immediately.
    if (ctx.currentTime < scheduledStart) {
      raf = requestAnimationFrame(frame);
      return;
    }
    let seconds = ctx.currentTime - origin;
    if (loop.value && seconds >= tl.sec(s.bars[to.value])) {
      const a = tl.sec(s.bars[from.value - 1]),
        b = tl.sec(s.bars[to.value]);
      seconds = a + ((seconds - a) % (b - a));
    } else if (seconds >= tl.total + 1) {
      stop();
      tick.value = 0;
      return;
    }
    tick.value = Math.max(0, Math.min(s.bars.at(-1)!, tl.tick(seconds)));
    raf = requestAnimationFrame(frame);
  }
  function begin() {
    const s = lib.score!,
      tl = time.value!;
    if (tick.value >= s.bars.at(-1)!) tick.value = 0;
    if (
      loop.value &&
      (tick.value < s.bars[from.value - 1] || tick.value >= s.bars[to.value])
    )
      tick.value = s.bars[from.value - 1];
    const when = ctx.currentTime + 0.04,
      offset = tick.value === 0 ? 0 : pad + tl.sec(tick.value);
    scheduledStart = when;
    origin = when - offset + pad;
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 12;
    limiter.connect(ctx.destination);
    for (let a of pcm) {
      const src = ctx.createBufferSource(),
        gain = ctx.createGain();
      src.buffer = a;
      src.connect(gain);
      gain.connect(limiter);
      if (loop.value) {
        src.loop = true;
        src.loopStart = pad + tl.sec(s.bars[from.value - 1]);
        src.loopEnd = pad + tl.sec(s.bars[to.value]);
      }
      gain.gain.value = 0;
      src.start(when, offset);
      sources.push(src);
      gains.push(gain);
    }
    apply();
    playing.value = true;
    frame();
  }
  async function play() {
    if (playing.value || loading.value) {
      stop();
      return;
    }
    if (!lib.score) return;
    const req = new AbortController();
    task = req;
    loading.value = true;
    try {
      ctx ??= new AudioContext();
      await ctx.resume();
      if (req.signal.aborted) return;
      if (!pcm.length) {
        const r = await job(
          { type: "listen", s: clean(lib.score), config: { ...config } },
          () => {},
          req.signal,
        );
        if (req.signal.aborted) return;
        pad = r.pad;
        pcm = r.channels.map((a: Float32Array) => {
          const b = ctx.createBuffer(1, a.length, R);
          b.getChannelData(0).set(a);
          return b;
        });
      }
      if (!req.signal.aborted) begin();
    } catch (e) {
      if (!req.signal.aborted) lib.fail(e, "播放音频");
    } finally {
      if (req === task) loading.value = false;
    }
  }
  function seek(t: number) {
    const resume = playing.value;
    stop();
    tick.value = Math.max(0, Math.min(t, lib.score!.bars.at(-1)!));
    if (resume) play();
  }
  function go(b: number) {
    seek(
      lib.score!.bars[Math.min(Math.max(1, b), lib.score!.bars.length - 1) - 1],
    );
  }
  watch([loop, from, to], () => {
    if (playing.value) seek(tick.value);
  });
  function reset() {
    solo.value = -1;
    vol.value.fill(100);
    mute.value.fill(false);
  }
  function practice(i: number, mode: string) {
    reset();
    if (mode === "solo") solo.value = i;
    if (mode === "突出") {
      vol.value.fill(20);
      vol.value[i] = 100;
    }
    if (mode === "缺声") mute.value[i] = true;
  }
  const preset = reactive({
    groups: [true, true, false, false, false],
    format: "mp3",
    bitrate: 192,
  });
  const count = computed(() =>
    lib.score
      ? variants(lib.score.voices, preset.groups, lib.score.accompaniment)
          .length
      : 0,
  );
  function exportAudio(only?: string) {
    const s = lib.score!;
    return lib.run("合成练习音频", async (signal, progress) => {
      const start = performance.now();
      const r = await job(
        {
          type: "export",
          config: { ...config },
          s: clean(s),
          ...preset,
          groups: [...preset.groups],
          only,
        },
        progress,
        signal,
      );
      const sec = ((performance.now() - start) / 1000).toFixed(2);
      if (await output(r.buf, s.title + "-练习." + r.format))
        lib.say("已导出 · 渲染和编码用时 " + sec + " 秒");
    });
  }
  return {
    config,
    playing,
    loading,
    tick,
    solo,
    vol,
    mute,
    loop,
    from,
    to,
    time,
    current,
    play,
    seek,
    stop,
    go,
    reset,
    practice,
    preset,
    count,
    exportAudio,
  };
}
