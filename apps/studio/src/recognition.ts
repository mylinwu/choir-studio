import { platform } from "./platform";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { musicxml } from "./formats";
import { addPiano } from "./harmony";
import { check } from "./core";

export async function imagePng(data: Uint8Array, enlargeSmall = false) {
  const bitmap = await createImageBitmap(new Blob([data.slice().buffer]), {
    imageOrientation: "from-image",
  }).catch(() => {
    throw Error("无法打开这张图片，请换用 JPG、PNG 或 WebP 图片");
  });
  const canvas = document.createElement("canvas");
  const small = Math.min(bitmap.width, bitmap.height) < 850;
  try {
    const scale = Math.min(
      enlargeSmall && small ? 2 : 1,
      3000 / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(4_900_000 / (bitmap.width * bitmap.height)),
    );
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw Error("无法处理谱面图片");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  const low = small || Math.min(canvas.width, canvas.height) < 850;
  const encoded = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error("无法处理谱面图片"))),
      "image/png",
    ),
  );
  canvas.width = canvas.height = 0;
  const png = new Uint8Array(await encoded.arrayBuffer());
  return { png, low };
}

export async function recognizeMobileImage(
  data: Uint8Array,
  title: string,
  signal: AbortSignal,
  report: (text: string, v: number) => void,
) {
  report("正在读取谱面图片", 0.05);
  const { png, low } = await imagePng(data);
  const id = crypto.randomUUID();
  const unlisten = await listen<{ id: string; stage: string }>(
    "mobile-recognition",
    ({ payload }) => {
      if (payload.id === id && !signal.aborted)
        report(
          payload.stage,
          payload.stage === "正在识别音符和声部" ? 0.55 : 0.18,
        );
    },
  );
  const cancel = () => {
    void invoke("cancel_mobile_recognition", { id }).catch(() => {});
  };
  signal.addEventListener("abort", cancel);
  try {
    if (signal.aborted) throw Error("已取消");
    const result = await invoke<{ xml: string; ms: number }>(
      "recognize_mobile_image",
      png,
      {
        headers: { "x-job": id },
      },
    );
    if (signal.aborted) throw Error("已取消");
    report("正在核对识谱结果", 0.92);
    let score;
    try {
      score = musicxml(new TextEncoder().encode(result.xml), title);
    } catch (e) {
      throw Error(
        "识谱结果无法试听：" +
          String(e).replace(/^Error: /, "") +
          "。请尝试重拍整页。",
        { cause: e },
      );
    }
    score.engine = "homr";
    score.recognitionMs = result.ms;
    score.issues.push("照片识谱可能漏音或漏行，请对照原谱确认首末小节和各声部");
    if (low) score.issues.push("图片分辨率偏低，建议用清晰原件重拍");
    return { score, png };
  } finally {
    signal.removeEventListener("abort", cancel);
    unlisten();
  }
}

// Estimate page orientation from horizontal projections of dark pixels, without altering source files.
export async function photo(data: Uint8Array) {
  const bitmap = await createImageBitmap(new Blob([data.slice().buffer]), {
    imageOrientation: "from-image",
  });
  const scale = Math.min(1, 3400 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale),
    h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, w, h);
  c.drawImage(bitmap, 0, 0, w, h);
  const pixels = c.getImageData(0, 0, w, h).data;
  // Detect staff groups (including short final systems) for comparison with OMR output.
  const peaks: number[] = [];
  let last = -3;
  for (let y = 0; y < h; y++) {
    let run = 0,
      max = 0;
    for (let x = 0; x < w; x++) {
      run = pixels[(y * w + x) * 4 + 1] < 165 ? run + 1 : 0;
      max = Math.max(max, run);
    }
    if (max > w * 0.12) {
      if (y - last > 2) peaks.push(y);
      last = y;
    }
  }
  let staffCount = 0;
  for (let i = 0; i + 4 < peaks.length; i++) {
    const step = (peaks[i + 4] - peaks[i]) / 4;
    if (
      step >= 4 &&
      peaks
        .slice(i, i + 5)
        .every(
          (y, j) =>
            Math.abs(y - peaks[i] - j * step) < Math.max(1.5, step * 0.1),
        )
    ) {
      staffCount++;
      i += 4;
    }
  }
  const pts: number[] = [];
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += Math.max(2, Math.floor(w / 350)))
      if (pixels[(y * w + x) * 4 + 1] < 110) pts.push(x, y);
  let best = 0,
    angle = 0;
  if (pts.length < 950000)
    for (const turn of [0, 90])
      for (let j = -16; j <= 16; j++) {
        const a = ((turn + j / 4) * Math.PI) / 180,
          sin = Math.sin(a),
          cos = Math.cos(a),
          bins = new Uint32Array(2 * (w + h) + 4);
        let score = 0;
        for (let i = 0; i < pts.length; i += 2)
          score += bins[Math.round(pts[i] * sin + pts[i + 1] * cos) + w + h]++;
        if (score > best) {
          best = score;
          angle = a;
        }
      }
  const co = Math.abs(Math.cos(angle)),
    si = Math.abs(Math.sin(angle));
  canvas.width = Math.ceil(w * co + h * si);
  canvas.height = Math.ceil(h * co + w * si);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.translate(canvas.width / 2, canvas.height / 2);
  c.rotate(angle);
  c.filter = "grayscale(1) contrast(1.14)";
  c.drawImage(bitmap, -w / 2, -h / 2, w, h);
  bitmap.close();
  const png = canvas.toDataURL("image/png");
  const clean = Uint8Array.from(atob(png.split(",")[1]), (a) =>
    a.charCodeAt(0),
  );
  return { pages: [png], clean, low: Math.min(w, h) < 850, angle, staffCount };
}
type Answer = {
  files: string[];
  pages: number;
  systems: number;
  partial: boolean;
  cached: boolean;
  ms: number;
};
export async function recognize(
  data: Uint8Array,
  ext: string,
  title: string,
  force: boolean,
  signal: AbortSignal,
  report: (text: string, v: number) => void,
  retry = false,
) {
  const id = crypto.randomUUID();
  const stop = await listen<{ id: string; pages: number; step: string }>(
    "recognition",
    ({ payload: p }) => {
      if (p.id === id)
        report(
          "增强识谱 · 已分析 " + p.pages + " 页 · " + p.step,
          Math.min(0.88, 0.12 + 0.055 * p.pages),
        );
    },
  );
  const cancel = () => {
    void invoke("cancel_recognition", { id });
  };
  signal.addEventListener("abort", cancel);
  try {
    if (signal.aborted) throw Error("已取消");
    report("正在运行本地 Audiveris", 0.1);
    const res = await invoke<Answer>("start_recognition", data, {
      headers: { "x-job": id, "x-ext": ext, "x-retry": retry ? "1" : "0" },
    });
    if (signal.aborted) throw Error("已取消");
    report("正在核对识谱结果", 0.9);
    const movements = res.files.map((f) =>
      musicxml(
        Uint8Array.from(atob(f), (x) => x.charCodeAt(0)),
        title,
        force,
      ),
    );
    const s = movements[0];
    for (const next of movements.slice(1)) {
      const offset = s.bars.at(-1)!;
      if (next.voices.length !== s.voices.length)
        throw Error("多个乐章的声部数不一致，请分乐章导入");
      s.notes.push(...next.notes.map((n) => ({ ...n, t: n.t + offset })));
      s.bars.push(...next.bars.slice(1).map((t) => t + offset));
      s.tempo.push(...next.tempo.map((t) => ({ ...t, t: offset + t.t })));
      s.xml = undefined;
      s.issues.push(...next.issues, "多个乐章已依次拼接，请检查声部顺序");
    }
    s.title = title;
    s.engine = "Audiveris";
    s.recognizedPages = res.pages;
    s.recognizedSystems = res.systems;
    s.recognitionMs = res.ms;
    if (res.partial) s.blocked = ["识谱引擎未能处理所有页面"];
    s.issues.push(
      "图像识谱可能漏音或遗漏短谱行，请对照原稿确认首末小节、休止和连线",
    );
    check(s);
    return s;
  } finally {
    stop();
    signal.removeEventListener("abort", cancel);
  }
}

export type ScanMode = "auto" | "jianpu" | "staff";

// dolce_omr::split_files expects a little-endian count, then length + bytes for each page.
export function scanPacket(pages: Uint8Array[]) {
  const size = pages.reduce((n, page) => n + 4 + page.length, 4);
  if (size > 64 * 1024 * 1024) throw Error("扫描件过大，请分段导入");
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, pages.length, true);
  let offset = 4;
  for (const page of pages) {
    view.setUint32(offset, page.length, true);
    bytes.set(page, offset + 4);
    offset += 4 + page.length;
  }
  return bytes;
}

export function encodeBase64(data: Uint8Array) {
  let a = "";
  for (let i = 0; i < data.length; i += 16384)
    a += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(a);
}

// Android postMessage expands a Uint8Array into a JSON number per byte.
export function scanPayload(pages: Uint8Array[], mobile: boolean) {
  const packet = scanPacket(pages);
  return mobile ? { packetBase64: encodeBase64(packet) } : packet;
}

export async function recognizeScan(
  pages: Uint8Array[],
  mode: ScanMode,
  title: string,
  force: boolean,
  signal: AbortSignal,
  report: (text: string, v: number) => void,
) {
  const id = crypto.randomUUID();
  const stop = await listen<{
    id: string;
    done: number;
    total: number;
    stage: string;
  }>("scan-progress", ({ payload }) => {
    if (payload.id !== id || signal.aborted) return;
    const { done, total, stage } = payload;
    const label =
      stage === "page"
        ? "正在检测五线谱"
        : stage === "load"
          ? "正在加载识谱模型"
          : "正在识别音符和声部";
    const fraction = done / Math.max(1, total);
    const detecting = stage === "load" || stage === "page";
    report(label, detecting ? 0.2 + 0.3 * fraction : 0.5 + 0.38 * fraction);
  });
  const cancel = () => {
    void invoke("cancel_scan", { id }).catch(() => {});
  };
  signal.addEventListener("abort", cancel);
  try {
    if (signal.aborted) throw Error("已取消");
    report("正在本机识谱", 0.2);
    const result = await invoke<{
      xml: string;
      numbered: boolean;
      missingPages: number[];
      defaultMeter: boolean;
    }>("scan_score", scanPayload(pages, platform.mobile), {
      headers: { "x-job": id, "x-mode": mode },
    });
    if (signal.aborted) throw Error("已取消");
    report("正在核对识谱结果", 0.92);
    const sourcePages = pages.map((_, i) => i).filter(i => !result.missingPages.includes(i + 1));
    const score = musicxml(new TextEncoder().encode(result.xml), title, force, sourcePages);
    check(score);
    score.title = title;
    score.engine = "Dolce";
    if (result.numbered) addPiano(score);
    const kind = result.numbered ? "简谱" : "五线谱";
    score.issues.push(
      `${kind}识别结果请对照原谱核对每页首末小节、调号、节奏和声部`,
    );
    if (result.defaultMeter) score.issues.push("未读到简谱拍号，请核对拍号");
    score.recognizedPages = pages.length - result.missingPages.length;
    if (result.missingPages.length)
      score.blocked = [
        `第 ${result.missingPages.join("、")} 页未找到${kind}，请核对原谱或分段导入`,
      ];
    return score;
  } finally {
    signal.removeEventListener("abort", cancel);
    stop();
  }
}
