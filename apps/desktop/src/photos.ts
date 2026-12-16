import { readFile, stat } from "@tauri-apps/plugin-fs";
export type SheetPhoto = { src: string; name: string; rotation: number };
export async function loadPhotos(paths: string[]) {
  if (
    paths.length > 30 ||
    !paths.every((x) => /\.(jpg|jpeg|png|webp|bmp)$/i.test(x))
  )
    throw Error("一次可选择同一曲目的 2 至 30 张 PNG、JPG、WebP 或 BMP");
  const result: SheetPhoto[] = [];
  let total = 0;
  try {
    for (const path of paths) {
      total += (await stat(path)).size;
      if (total > 64 * 1024 * 1024)
        throw Error("照片合计超过 64 MB，请分批导入");
      const bytes = await readFile(path);
      // Decode sequentially and limit the thumbnail list's memory footprint.
      const bitmap = await createImageBitmap(new Blob([bytes.slice().buffer]), {
        imageOrientation: "from-image",
      });
      const c = document.createElement("canvas");
      const scale = Math.min(1, 3200 / Math.max(bitmap.width, bitmap.height));
      c.width = Math.round(bitmap.width * scale);
      c.height = Math.round(bitmap.height * scale);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bitmap, 0, 0, c.width, c.height);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) =>
        c.toBlob(
          (b) => (b ? resolve(b) : reject(Error("转换失败"))),
          "image/jpeg",
          0.97,
        ),
      );
      result.push({
        src: URL.createObjectURL(blob),
        rotation: 0,
        name: path.split(/[\\/]/).pop()!,
      });
    }
    return result;
  } catch (e) {
    result.forEach((x) => URL.revokeObjectURL(x.src));
    throw e;
  }
}
// Each JPEG becomes a page, keeping a single book for cross-page interpretation.
export async function photoBook(images: SheetPhoto[]) {
  const chunks: BlobPart[] = [],
    offsets: number[] = [0];
  let size = 0;
  const append = (data: string | ArrayBuffer) => {
    chunks.push(data);
    size += typeof data === "string" ? data.length : data.byteLength;
  };
  function start(n: number) {
    offsets[n] = size;
    append(n + " 0 obj\n");
  }
  append("%PDF-1.4\n");
  start(1);
  append("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  start(2);
  append(
    "<< /Type /Pages /Count " +
      images.length +
      " /Kids [" +
      images.map((_, i) => i * 3 + 3 + " 0 R").join(" ") +
      "] >>\nendobj\n",
  );
  for (const [i, p] of images.entries()) {
    const img = await createImageBitmap(await (await fetch(p.src)).blob());
    const c = document.createElement("canvas"),
      r = p.rotation % 360;
    c.width = r % 180 ? img.height : img.width;
    c.height = r % 180 ? img.width : img.height;
    const ctx = c.getContext("2d")!;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((r * Math.PI) / 180);
    ctx.filter = "grayscale(1)";
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    img.close();
    const blob = await new Promise<Blob>((resolve, reject) =>
      c.toBlob(
        (b) => (b ? resolve(b) : reject(Error("转换失败"))),
        "image/jpeg",
        0.97,
      ),
    );
    const w = Math.round((c.width * 792) / Math.max(c.width, c.height)),
      h = Math.round((c.height * 792) / Math.max(c.width, c.height)),
      id = 3 + i * 3;
    start(id);
    append(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
        w +
        " " +
        h +
        "] /Resources << /XObject << /Im " +
        (id + 1) +
        " 0 R >> >> /Contents " +
        (id + 2) +
        " 0 R >>\nendobj\n",
    );
    start(id + 1);
    append(
      "<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width " +
        c.width +
        " /Height " +
        c.height +
        " /Filter /DCTDecode /Length " +
        blob.size +
        " >>\nstream\n",
    );
    append(await blob.arrayBuffer());
    append("\nendstream\nendobj\n");
    const cmd = "q " + w + " 0 0 " + h + " 0 0 cm /Im Do Q\n";
    start(id + 2);
    append(
      "<< /Length " +
        cmd.length +
        " >>\nstream\n" +
        cmd +
        "endstream\nendobj\n",
    );
  }
  const x = size;
  append("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (const offset of offsets.slice(1))
    append(String(offset).padStart(10, "0") + " 00000 n \n");
  append(
    "trailer\n<< /Root 1 0 R /Size " +
      offsets.length +
      " >>\nstartxref\n" +
      x +
      "\n%%EOF\n",
  );
  return new File(
    chunks,
    images[0].name.replace(/\.[^.]+$/, "") + " 合谱.pdf",
    { type: "application/pdf" },
  );
}
