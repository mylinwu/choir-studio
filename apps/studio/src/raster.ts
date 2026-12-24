import * as mupdf from "mupdf";

// Render the whole document in order so Dolce can infer key and voices across pages.
export function rasterize(
  bytes: Uint8Array,
  ext: string,
  mobile: boolean,
  progress: (done: number, total: number) => void,
) {
  const doc = mupdf.Document.openDocument(
    bytes,
    ext === "pdf" ? "application/pdf" : "image/tiff",
  );
  const pages: Uint8Array[] = [];
  try {
    const count = doc.countPages();
    if (!count) throw Error("没有可读取的页面");
    const limit = mobile ? 12 : 40;
    if (count > limit) throw Error(`扫描件请分段导入，每次最多 ${limit} 页`);
    // Dolce stacks pages vertically, padding narrower pages to the widest one.
    // Fit the whole canvas, including mixed landscape/portrait documents.
    const sizes = Array.from({ length: count }, (_, i) => {
      const page = doc.loadPage(i);
      try {
        const [x, y, right, bottom] = page.getBounds();
        const width = right - x,
          height = bottom - y;
        if (!(width > 0 && height > 0)) throw Error(`第 ${i + 1} 页尺寸无效`);
        const scale = Math.min(
          3000 / Math.max(width, height),
          Math.sqrt(4_800_000 / (width * height)),
        );
        return { width: width * scale, height: height * scale, scale };
      } finally {
        page.destroy();
      }
    });
    const width = Math.max(...sizes.map((size) => size.width));
    const height = sizes.reduce((sum, size) => sum + size.height, 0);
    // Leave room for MuPDF rounding page bounds outwards.
    const fit = Math.min(
      1,
      Math.sqrt((mobile ? 23_500_000 : 79_000_000) / (width * height)),
    );
    for (let i = 0; i < count; i++) {
      const page = doc.loadPage(i);
      try {
        const scale = sizes[i].scale * fit;
        const pix = page.toPixmap(
          mupdf.Matrix.scale(scale, scale),
          mupdf.ColorSpace.DeviceGray,
          false,
        );
        try {
          pages.push(pix.asPNG().slice());
        } finally {
          pix.destroy();
        }
      } finally {
        page.destroy();
      }
      progress(i + 1, count);
    }
    return pages;
  } finally {
    doc.destroy();
  }
}
