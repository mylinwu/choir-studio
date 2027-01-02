import { reportError, writeLog } from "./logging";
import { assess } from "./inference";
import {
  encodeBase64,
  imagePng,
  photo,
  recognize,
  recognizeMobileImage,
  recognizeScan,
  type ScanMode,
} from "./recognition";
import { defineStore } from "pinia";
import { ref, shallowRef, computed, toRaw } from "vue";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { platform, OMR_UNAVAILABLE_ON_MOBILE } from "./platform";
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
const dec = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function db(
  key: string,
  value?: string,
  index?: string,
): Promise<string> {
  if (native) return invoke("library", { key, value, index });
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
      if (index !== undefined) s.put(index, "index");
      t.oncomplete = () => {
        d.close();
        res(q.result || "");
      };
      t.onabort = () => {
        d.close();
        rej(t.error);
      };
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
      const error = Error(typeof e === "string" ? e : e.message);
      if (e?.stack) error.stack = e.stack;
      reject(error);
    };
    signal.onabort = () => fail("已取消");
    worker.onmessage = ({ data: m }) => {
      if (m.status) {
        progress(m.status, m.progress);
        return;
      }
      if (m.error) fail({ message: m.error, stack: m.stack });
      else {
        worker.terminate();
        resolve(m);
      }
    };
    worker.onerror = (e) =>
      fail({
        message: e.message || "音频或识谱引擎加载失败",
        stack: `${e.filename}:${e.lineno}:${e.colno}`,
      });
    worker.onmessageerror = () => fail("引擎返回数据无法解析");
    if (signal.aborted) return fail("已取消");
    worker.postMessage({
      ...data,
      bankUrl: new URL("./piano.bin", location.href).href,
    });
  });
}
type Report = (text: string, value: number) => void;

async function importScan(
  data: Uint8Array,
  ext: string,
  name: string,
  mode: ScanMode,
  enhance: boolean,
  force: boolean,
  signal: AbortSignal,
  report: Report,
): Promise<Score> {
  const multipage = ["pdf", "tif", "tiff"].includes(ext);
  const hasFallback = platform.omr || (platform.imageOmr && !multipage);
  if (!enhance && !(mode === "staff" && hasFallback)) {
    try {
      let pages: Uint8Array[];
      let low = false;
      if (multipage) {
        pages = (
          await job(
            { type: "raster", bytes: data, ext, mobile: platform.mobile },
            report,
            signal,
          )
        ).pages;
      } else {
        report("正在读取谱面图片", 0.05);
        // Thin staff lines in small scans can be mistaken for numbered notation.
        const image = await imagePng(data, mode !== "jianpu");
        pages = [image.png];
        low = image.low;
      }
      const score = await recognizeScan(
        pages,
        mode,
        name,
        force,
        signal,
        report,
      );
      score.pages = pages.map((page) => "data:image/png;base64," + encodeBase64(page));
      if (low) score.issues.push("图片分辨率偏低，建议用清晰原件重拍");
      return score;
    } catch (e) {
      if (signal.aborted || mode !== "auto" || !hasFallback) throw e;
      writeLog("warn", "Dolce 识谱回退", e);
      report("正在尝试五线谱识别", 0.1);
    }
  }
  if (platform.imageOmr) {
    const { score, png } = await recognizeMobileImage(
      data,
      name,
      signal,
      report,
    );
    score.pages = ["data:image/png;base64," + encodeBase64(png)];
    return score;
  }
  return desktopScan(data, ext, name, enhance, force, signal, report);
}

async function desktopScan(
  data: Uint8Array,
  ext: string,
  name: string,
  enhance: boolean,
  force: boolean,
  signal: AbortSignal,
  report: Report,
): Promise<Score> {
  let s: Score;
  let pages: string[] = [],
    bytes: Uint8Array = data,
    kind = ext,
    low = false,
    staves = 0;
  if (!["pdf", "tif", "tiff"].includes(ext)) {
    const result = await photo(data);
    pages = result.pages;
    staves = result.staffCount;
    low = result.low;
    if (result.angle !== 0 || ext !== "png") {
      bytes = result.clean;
      kind = "png";
    }
  } else {
    try {
      pages = (await job({ type: "preview", bytes: data, ext }, report, signal))
        .pages;
    } catch (e) {
      if (signal.aborted) throw e;
      writeLog("warn", "原稿预览失败", e);
    }
  }
  try {
    s = await recognize(bytes, kind, name, force, signal, report, enhance);
  } catch (e) {
    if (signal.aborted || bytes === data || ext === "webp") throw e;
    writeLog("warn", "增强图像识谱重试", e);
    report("增强图像未识别，正在重试原稿", 0.1);
    s = await recognize(data, ext, name, force, signal, report, true);
  }
  if (s.recognizedSystems && staves > s.recognizedSystems)
    s.blocked = [
      "疑似漏识谱表（检测到 " +
        staves +
        " 行，识别到 " +
        s.recognizedSystems +
        " 行），请核对原稿或重新导入",
    ];
  s.pages = pages;
  if (pages.length > 1 && s.recognizedPages !== pages.length)
    s.blocked = ["识谱页面与原稿页数不符，请检查封面或缺页"];
  if (low) s.issues.push("图片分辨率偏低，建议用清晰原件重拍");
  return s;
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
  let toast = 0,
    controller = new AbortController(),
    timer = 0;
  function fail(error: unknown, source = "曲库操作") {
    reportError(error, source);
    say(error);
  }
  function say(s: any) {
    message.value = String(s).replace(/^(Error: )+/, "");
    clearTimeout(toast);
    toast = window.setTimeout(() => (message.value = ""), 6500);
  }
  const item = computed(() => items.value.find((a) => a.id === current.value));
  const saveError = ref("");
  let dirty = false,
    songDirty = false,
    saveTimer = 0;
  let saving: Promise<boolean> | undefined;
  const unsaved = () => dirty || !!saving;

  async function writeChanges() {
    while (dirty) {
      const storeSong = songDirty;
      dirty = songDirty = false;
      try {
        const meta = JSON.stringify({
          items: items.value,
          folders: folders.value,
        });
        if (storeSong && score.value) {
          const id = current.value;
          const { value } = await job(
            {
              type: "save",
              s: toRaw(score.value),
              base: toRaw(baseline.value),
            },
            () => {},
            new AbortController().signal,
          );
          await db(id, value, meta);
        } else await db("index", meta);
        saveError.value = "";
      } catch (e) {
        dirty = true;
        songDirty ||= storeSong;
        saveError.value = "未保存：" + e;
        reportError(e, "保存曲库");
        return false;
      }
    }
    return true;
  }
  async function flush(): Promise<boolean> {
    clearTimeout(saveTimer);
    if (!saving && dirty)
      saving = writeChanges().finally(() => {
        saving = undefined;
      });
    if (saving && !(await saving)) return false;
    return dirty ? flush() : true;
  }
  function persist(storeSong = false) {
    dirty = true;
    songDirty ||= storeSong;
    return flush();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void flush();
  });
  window.addEventListener("beforeunload", (event) => {
    if (!unsaved()) return;
    void flush();
    event.preventDefault();
    event.returnValue = true;
  });
  async function init() {
    let str = await db("index");
    if (str) {
      const a = JSON.parse(str);
      items.value = a.items;
      folders.value = a.folders;
    }
  }
  async function close() {
    if (!(await flush())) return false;
    current.value = "";
    score.value = baseline.value = undefined;
    return true;
  }
  async function load(id: string) {
    if (!(await flush())) throw Error("请先重试保存");
    if (id === current.value) return;
    const data = await db(id);
    if (!data) throw Error("找不到工程");
    const { s, base } = unpack(dec(data));
    if (!(await flush())) throw Error("请先重试保存");
    current.value = id;
    score.value = { ...s, title: item.value!.title };
    baseline.value = base ?? s;
    item.value!.voices = s.voices.length;
    item.value!.access = Date.now();
    await persist();
  }
  async function add(s: Score, folder: string, base?: Score | null) {
    check(s);
    if (!(await flush())) return false;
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
      if (!controller.signal.aborted) reportError(e, label);
      say(e);
    } finally {
      task.value = "";
      clearInterval(timer);
      elapsed.value = (performance.now() - now) / 1000;
    }
  }
  const enhance = ref(false);
  const scanMode = ref<ScanMode>("auto");
  async function importFile(file: File | string, folder = "", force = false) {
    const title =
      typeof file === "string" ? file.split(/[\\/]/).pop()! : file.name;
    const image =
      /\.(jpe?g|png|bmp|webp|tiff?|heic|heif)$/i.test(title) ||
      (typeof file !== "string" && file.type.startsWith("image/"));
    await run("读取 " + title, async (signal, report) => {
      const size = typeof file === "string" ? (await stat(file)).size : file.size;
      const largePdf = platform.mobile && /\.pdf$/i.test(title);
      const limit = largePdf ? 160 : 64;
      if (size > limit * 1024 * 1024)
        throw Error(`文件超过 ${limit} MB`);
      if (!platform.omr && !platform.imageOmr && image)
        throw Error(
          platform.mobile
            ? OMR_UNAVAILABLE_ON_MOBILE
            : "此文件需要本地增强识谱，请在完整桌面版导入或使用 MusicXML",
        );
      const data =
        typeof file === "string"
          ? await readFile(file)
          : new Uint8Array(await file.arrayBuffer());
      if (!data.length)
        throw Error(
          "读取到的文件是空的。刚保存的文件可能还没被系统索引完，请稍等片刻再选择，或在文件管理器中确认文件完整。",
        );
      let s: Score,
        base: Score | null = null;
      const name = title.replace(/\.[^.]+$/, "");
      if (/\.choir$/i.test(title)) {
        ({ s, base } = unpack(data));
      } else {
        const ext = title.split(".").pop()!.toLowerCase();
        if (ext === "pdf" || image) {
          const mode = scanMode.value;
          const enhanced = enhance.value && platform.omr && mode !== "jianpu";
          const quick = ext === "pdf" && mode === "auto" && !enhanced;
          let quickScore: Score | undefined;
          if (quick) {
            try {
              const result = await job(
                {
                  type: "pdf",
                  bytes: data,
                  title: name,
                  preview: !platform.mobile || size <= 16 * 1024 * 1024,
                },
                report,
                signal,
              );
              check(result.score);
              quickScore = result.score;
            } catch (e) {
              if (signal.aborted) return;
              writeLog("warn", "快速识谱回退", e);
            }
          }
          if (quickScore) {
            s = quickScore;
            if (!s.pages.length) {
              try {
                s.pages = (
                  await job(
                    { type: "preview", bytes: data, ext },
                    report,
                    signal,
                  )
                ).pages;
              } catch (e) {
                if (signal.aborted) return;
                writeLog("warn", "原稿预览失败", e);
                s.issues.push("原稿预览失败，请另外保留原 PDF");
              }
            }
          } else if (platform.omr || platform.imageOmr) {
            s = await importScan(
              data,
              ext,
              name,
              mode,
              enhanced,
              force,
              signal,
              report,
            );
          } else {
            throw Error(
              platform.mobile
                ? OMR_UNAVAILABLE_ON_MOBILE
                : "此文件需要本地增强识谱，请在完整桌面版导入或使用 MusicXML",
            );
          }
          if (ext === "pdf") {
            if (!platform.mobile || size <= 16 * 1024 * 1024) s.original = encodeBase64(data);
            else s.issues.push("原 PDF 较大，工程仅保存识谱预览页；请单独保留原 PDF");
          } else if (!platform.mobile) {
            s.image = encodeBase64(data);
            s.imageExt = ext;
          }
        } else if (/^(mid|midi)$/.test(ext)) s = midi(data, name, force);
        else if (/^(xml|mxl|musicxml)$/.test(ext))
          s = musicxml(data, name, force);
        else throw Error("文件格式不支持，请选择乐谱、图片或 .choir");
        assess(s);
        s.recognitionMs = Math.round(elapsed.value * 1000) || s.recognitionMs;
      }
      if (!signal.aborted) {
        if (!(await add(s, folder, base))) return;
        say("已导入 " + s.title + " · " + (s.bars.length - 1) + " 小节");
      }
    });
  }
  async function pick() {
    const path = await open({
      multiple: true,
      filters: [
        {
          name: "乐谱",
          extensions: [
            "pdf",
            "jpg",
            "jpeg",
            "png",
            "bmp",
            "webp",
            "tiff",
            "tif",
            "musicxml",
            "xml",
            "mxl",
            "mid",
            "midi",
            "choir",
          ],
        },
      ],
    });
    return path || [];
  }
  function edit(s: Score) {
    score.value = s;
    Object.assign(item.value!, {
      review: !!issues.value.length,
      time: s.tempo[0].b,
      duration: timeline(s).total,
      voices: s.voices.length,
    });
    dirty = songDirty = true;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void flush(), 350);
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
    flush,
    unsaved,
    saveError,
    clearCache: () =>
      invoke("clear_recognition_cache")
        .then(() => say("缓存已清理"))
        .catch((e) => fail(e, "清理识谱缓存")),
    enhance,
    scanMode,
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
    fail,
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
