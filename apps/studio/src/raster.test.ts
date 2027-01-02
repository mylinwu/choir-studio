import { expect, it } from "vitest";
import { PDFDocument } from "mupdf";
import { rasterize } from "./raster";
import { scanPacket, scanPayload } from "./recognition";

function documentWithPages(count: number) {
  const doc = new PDFDocument();
  for (let i = 0; i < count; i++) {
    const page = doc.addPage(
      [0, 0, 400, 600],
      i % 2 ? 90 : 0,
      {},
      "0 g 100 100 20 20 re f",
    );
    doc.insertPage(-1, page);
    page.destroy();
  }
  const buffer = doc.saveToBuffer();
  const bytes = buffer.asUint8Array().slice();
  buffer.destroy();
  doc.destroy();
  return bytes;
}

it("保留 PDF 页序、旋转方向和逐页 PNG 边界", () => {
  const done: number[] = [];
  const pages = rasterize(documentWithPages(2), "pdf", true, (n) =>
    done.push(n),
  );
  expect(done).toEqual([1, 2]);
  const bytes = scanPacket(pages);
  const view = new DataView(bytes.buffer);
  expect(view.getUint32(0, true)).toBe(2);
  let offset = 4;
  for (const [index, page] of pages.entries()) {
    expect(view.getUint32(offset, true)).toBe(page.length);
    offset += 4;
    expect(view.getUint32(offset)).toBe(0x89504e47);
    expect(view.getUint32(offset + 16) > view.getUint32(offset + 20)).toBe(
      index === 1,
    );
    offset += page.length;
  }
  expect(offset).toBe(bytes.length);
});

it("手机端完整渲染八页 PDF，识谱包不超过原生上限", () => {
  const pages = rasterize(documentWithPages(8), "pdf", true, () => {});
  expect(pages).toHaveLength(8);
  expect(scanPacket(pages).length).toBeLessThan(64 * 1024 * 1024);
});

it("手机端在渲染前拒绝超过限制的扫描件", () => {
  expect(() => rasterize(documentWithPages(13), "pdf", true, () => {})).toThrow(
    "12 页",
  );
});

it("手机识谱按 Base64 传输，解码后与桌面多页数据逐字节一致", () => {
  const pages = [new Uint8Array(17000).fill(255), new Uint8Array([0, 128])];
  const mobile = scanPayload(pages, true);
  expect(scanPayload(pages, false)).toEqual(scanPacket(pages));
  if (!("packetBase64" in mobile)) throw Error("缺少手机识谱数据");
  const decoded = Uint8Array.from(atob(mobile.packetBase64), (c) => c.charCodeAt(0));
  expect(decoded).toEqual(scanPacket(pages));
});
