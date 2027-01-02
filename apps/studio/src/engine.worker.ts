import { pack } from "./formats";
import { audio, mix, wav, exportVariants, R } from "./sound";
import { zipSync, strToU8 } from "fflate";
import { check } from "./core";
import { createMp3Encoder } from "wasm-media-encoders";
const notify = (value: unknown, transfer: Transferable[] = []) =>
  self.postMessage(value, { transfer });
self.onmessage = async ({ data }) => {
  try {
    const { type, s, config, groups, format, bitrate, bytes, title } = data;
    const start = performance.now();
    if (type === "save") {
      const bytes = pack(s, data.base);
      let raw = "";
      for (let i = 0; i < bytes.length; i += 16384)
        raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
      notify({ value: btoa(raw) });
      return;
    }
    if (type === "raster") {
      const { rasterize } = await import("./raster");
      const pages = rasterize(bytes, data.ext, data.mobile, (done, total) =>
        notify({ status: `正在读取扫描件 · ${done}/${total} 页`, progress: 0.2 * done / total }),
      );
      notify({ pages }, pages.map((page) => page.buffer));
      return;
    }
    if (type === "preview") {
      const m = await import("mupdf");
      const doc = m.Document.openDocument(
        bytes,
        data.ext === "pdf" ? "application/pdf" : "image/tiff",
      );
      const pages: string[] = [];
      try {
        if (doc.countPages() > 150) throw Error("请分册导入");
        const pageBudget = Math.floor(36 * 1024 * 1024 / doc.countPages());
        for (let i = 0; i < doc.countPages(); i++) {
          const p = doc.loadPage(i);
          try {
            const [, , w, h] = p.getBounds();
            let scale = Math.min(1200 / w, 1700 / h);
            let png: Uint8Array | undefined;
            for (let attempt = 0; attempt < 10; attempt++) {
              const pix = p.toPixmap(
                m.Matrix.scale(scale, scale),
                m.ColorSpace.DeviceGray,
              );
              try {
                const candidate = pix.asPNG();
                if (candidate.length <= pageBudget) png = candidate.slice();
              } finally {
                pix.destroy();
              }
              if (png) break;
              scale *= 0.7;
            }
            if (!png) throw Error("原稿预览过大，请分册导入");
            let str = "";
            for (let j = 0; j < png.length; j += 16384)
              str += String.fromCharCode(...png.subarray(j, j + 16384));
            pages.push("data:image/png;base64," + btoa(str));
          } finally {
            p.destroy();
          }
        }
      } finally {
        doc.destroy();
      }
      notify({ pages });
      return;
    }
    if (type === "pdf") {
      const { pdf } = await import("./pdf");
      const score = pdf(
        bytes,
        title,
        (n) => notify({ status: "分析谱面", progress: n }),
        data.preview !== false,
      );
      check(score);
      notify({ score });
      return;
    }
    check(s);
    const bank = new Int16Array(
      await (await fetch(data.bankUrl)).arrayBuffer(),
    );
    if (bank.length !== R * 96) throw Error("未找到钢琴音色");
    const { tracks, click, pad } = audio(s, config, bank);
    if (type === "listen") {
      const channels = click ? [...tracks, click] : tracks;
      notify(
        { channels, pad },
        channels.map((t) => t.buffer),
      );
      return;
    }
    const list = exportVariants(s, groups, config, data.only);
    if (!list.length) throw Error("所选声部在当前范围内没有可播放的音符");
    const encoder = format === "mp3" ? await createMp3Encoder() : null;
    const files: Record<string, Uint8Array> = {};
    for (let [i, f] of list.entries()) {
      notify({ status: "编码 " + f.path, progress: i / list.length });
      const a = mix(tracks, f.gains, click);
      let buf: Uint8Array;
      if (format === "wav") buf = wav(a);
      else {
        const chunks: Uint8Array[] = [];
        encoder!.configure({
          channels: 1,
          sampleRate: R,
          outputSampleRate: R,
          bitrate,
        });
        for (let j = 0; j < a.length; j += 32768)
          chunks.push(
            encoder!
              .encode([
                Float32Array.from(a.subarray(j, j + 32768), (x) => x / 32768),
              ])
              .slice(),
          );
        chunks.push(encoder!.finalize().slice());
        buf = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
        let k = 0;
        for (const chunk of chunks) {
          buf.set(chunk, k);
          k += chunk.length;
        }
      }
      if (list.length === 1) {
        notify({ buf, format }, [buf.buffer]);
        return;
      }
      files[f.path + "." + format] = buf;
    }
    files["说明.txt"] = strToU8(
      s.title +
        " · Choir Studio\r\n速度 " +
        config.speed +
        "%  移调 " +
        config.shift +
        " 半音\r\nSalamander Grand Piano © Alexander Holm · CC BY 3.0 · 调音、裁切、重采样及混音\r\nhttps://github.com/Tonejs/audio/tree/master/salamander\r\nhttps://creativecommons.org/licenses/by/3.0/",
    );
    notify({ status: "打包练习音频", progress: 0.99 });
    const buf = zipSync(files, { level: 0 });
    notify({ buf, format: "zip", ms: performance.now() - start }, [buf.buffer]);
  } catch (e) {
    notify({ error: String(e), stack: e instanceof Error ? e.stack : "" });
  }
};
