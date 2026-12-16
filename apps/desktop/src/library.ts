import { defineStore } from "pinia";
import { ref, shallowRef, computed, toRaw } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile, stat } from "@tauri-apps/plugin-fs";
import { type Score, check, diagnostics, timeline } from "./core";
import { pack, unpack, musicxml, midi, toMidi } from "./formats";
export const native = isTauri();
type Item = {
  id: string;
  title: string;
  key: string;
  time: number;
  duration?: number;
  voices: number;
  folder: string;
  fav: boolean;
  trash: boolean;
  access: number;
  review: boolean;
};
function enc(data: Uint8Array) {
  let a = "";
  for (let i = 0; i < data.length; i += 16384)
    a += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(a);
}
const dec = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function db(key: string, value?: string): Promise<string> {
  if (native) return invoke("library", { key, value });
  return new Promise((res, rej) => {
    const req = indexedDB.open("ChoirStudio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("data");
    req.onerror = () => rej(req.error);
    req.onsuccess = () => {
      let d = req.result,
        t = d.transaction("data", "readwrite"),
        s = t.objectStore("data"),
        q =
          value === undefined
            ? s.get(key)
            : value
              ? s.put(value, key)
              : s.delete(key);
      t.oncomplete = () => {
        d.close();
        res(q.result || "");
      };
      t.onabort = () => rej(t.error);
    };
  });
}
export async function output(data: Uint8Array, name: string) {
  name = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
  if (native) {
    const path = await save({ defaultPath: name });
    if (!path) return false;
    await writeFile(path, data);
  } else {
    const a = document.createElement("a");
    a.download = name;
    a.href = URL.createObjectURL(new Blob([data.slice().buffer]));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return true;
}
export function job(
  data: any,
  progress: (x: string, n: number) => void,
  signal: AbortSignal,
) {
  return new Promise<any>((resolve, reject) => {
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module",
    });
    const fail = (e: any) => {
      worker.terminate();
      reject(Error(e));
    };
    signal.onabort = () => fail("已取消");
    worker.onmessage = ({ data: m }) => {
      if (m.status) {
        progress(m.status, m.progress);
        return;
      }
      if (m.error) fail(m.error);
      else {
        worker.terminate();
        resolve(m);
      }
    };
    worker.onerror = (e) => fail(e.message || "音频或识谱引擎加载失败");
    if (signal.aborted) return fail("已取消");
    worker.postMessage({
      ...data,
      bankUrl: new URL("./piano.bin", location.href).href,
    });
  });
}
export const useLibrary = defineStore("library", () => {
  const items = ref<Item[]>([]),
    folders = ref<string[]>([]),
    current = ref(""),
    score = shallowRef<Score>(),
    baseline = shallowRef<Score>();
  const message = ref(""),
    task = ref(""),
    progress = ref(0),
    elapsed = ref(0),
    issues = computed(() =>
      score.value ? [...score.value.issues, ...diagnostics(score.value)] : [],
    );
  let pending = Promise.resolve(),
    toast = 0,
    controller = new AbortController(),
    timer = 0;
  function say(s: any) {
    message.value = String(s);
    clearTimeout(toast);
    toast = window.setTimeout(() => (message.value = ""), 6500);
  }
  const item = computed(() => items.value.find((a) => a.id === current.value));
  function persist(storeSong = false) {
    const id = current.value,
      sc = score.value,
      base = baseline.value,
      meta = JSON.stringify({ items: items.value, folders: folders.value });
    pending = pending
      .then(async () => {
        if (storeSong && sc) await db(id, enc(pack(sc, base)));
        await db("index", meta);
      })
      .catch((e) => say("保存失败：" + e));
    return pending;
  }
  async function init() {
    let str = await db("index");
    if (str) {
      const a = JSON.parse(str);
      items.value = a.items;
      folders.value = a.folders;
    }
  }
  function close() {
    current.value = "";
    score.value = baseline.value = undefined;
  }
  async function load(id: string) {
    await pending;
    const data = await db(id);
    if (!data) throw Error("找不到工程");
    const { s, base } = unpack(dec(data));
    current.value = id;
    score.value = { ...s, title: item.value!.title };
    baseline.value = base ?? s;
    item.value!.access = Date.now();
    await persist();
  }
  function add(s: Score, folder: string, base?: Score | null) {
    check(s);
    const id = crypto.randomUUID();
    current.value = id;
    score.value = s;
    baseline.value = base ?? s;
    items.value.unshift({
      id,
      title: s.title,
      key: s.key,
      time: s.tempo[0].b,
      duration: timeline(s).total,
      voices: s.voices.length,
      folder,
      fav: false,
      trash: false,
      access: Date.now(),
      review: issues.value.length > 0,
    });
    return persist(true);
  }
  async function run(
    label: string,
    fn: (
      signal: AbortSignal,
      report: (x: string, n: number) => void,
    ) => Promise<void>,
  ) {
    if (task.value) {
      say("已有任务在运行");
      return;
    }
    progress.value = elapsed.value = 0;
    task.value = label;
    controller = new AbortController();
    const now = performance.now();
    timer = window.setInterval(
      () => (elapsed.value = (performance.now() - now) / 1000),
      200,
    );
    try {
      await fn(controller.signal, (x, n) => {
        task.value = x;
        progress.value = n;
      });
    } catch (e) {
      say(e);
    } finally {
      task.value = "";
      clearInterval(timer);
      elapsed.value = (performance.now() - now) / 1000;
    }
  }
  async function importFile(file: File | string, folder = "", force = false) {
    const title =
      typeof file === "string" ? file.split(/[\\/]/).pop()! : file.name;
    await run("读取 " + title, async (signal, report) => {
      if (
        (typeof file === "string" ? (await stat(file)).size : file.size) >
        64 * 1024 * 1024
      )
        throw Error("文件超过 64 MB");
      const data =
        typeof file === "string"
          ? await readFile(file)
          : new Uint8Array(await file.arrayBuffer());
      let s: Score,
        base: Score | null = null;
      const name = title.replace(/\.[^.]+$/, "");
      if (/\.choir$/i.test(title)) {
        ({ s, base } = unpack(data));
      } else if (/\.pdf$/i.test(title))
        s = (
          await job({ type: "pdf", bytes: data, title: name }, report, signal)
        ).score;
      else if (/\.midi?$/i.test(title)) s = midi(data, name, force);
      else if (/\.(xml|musicxml|mxl)$/i.test(title))
        s = musicxml(data, name, force);
      else
        throw Error(
          "暂不支持该文件，请选择电子 PDF、MusicXML、MXL、MIDI 或 .choir",
        );
      if (/\.pdf$/i.test(title)) s.original = enc(data);
      if (!signal.aborted) {
        await add(s, folder, base);
        say("已导入 " + s.title + " · " + (s.bars.length - 1) + " 小节");
      }
    });
  }
  async function scan(folder: string) {
    await run("本地扫描识谱", async (signal) => {
      signal.onabort = () => {
        void invoke("cancel_scan");
      };
      const data = await invoke<ArrayBuffer>("scan_score");
      if (!signal.aborted) {
        const s = musicxml(new Uint8Array(data), "扫描乐谱");
        s.issues.push("扫描识别结果需逐小节校对");
        await add(s, folder);
      }
    });
  }
  async function pick(folder: string, force: boolean) {
    const path = await open({
      filters: [
        {
          name: "乐谱",
          extensions: ["pdf", "musicxml", "xml", "mxl", "mid", "midi", "choir"],
        },
      ],
    });
    if (path) await importFile(path, folder, force);
  }
  function edit(s: Score) {
    score.value = s;
    Object.assign(item.value!, {
      review: !!issues.value.length,
      time: s.tempo[0].b,
      duration: timeline(s).total,
      voices: s.voices.length,
    });
    persist(true);
  }
  async function share(type: string, source: boolean) {
    const s = score.value!;
    if (
      await output(
        type === "mid" ? toMidi(s) : pack(s, baseline.value, source),
        s.title + "." + type,
      )
    )
      say("文件已保存");
  }
  return {
    init,
    scan,
    items,
    folders,
    current,
    item,
    score,
    baseline,
    issues,
    task,
    message,
    say,
    progress,
    elapsed,
    run,
    cancel: () => controller.abort(),
    share,
    add,
    edit,
    load,
    importFile,
    pick,
    persist,
    close,
  };
});
