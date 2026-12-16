import fs from "node:fs";
import { pdf } from "../../src/pdf.ts";
import { JSDOM } from "jsdom";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
globalThis.DOMParser = new JSDOM("").window.DOMParser;
let mod = { exports: {} };
new Function(
  "module",
  "exports",
  "require",
  buildSync({
    entryPoints: ["src/formats.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    write: false,
  }).outputFiles[0].text,
)(mod, mod.exports, createRequire(import.meta.url));
const base = process.env.USERPROFILE + "/Downloads/the-solid-rock";
const s = pdf(fs.readFileSync(base + ".pdf"), "test", undefined, false),
  r = mod.exports.musicxml(fs.readFileSync(base + ".musicxml"), "ref");
console.log(s.bars.length - 1, s.notes.length, r.notes.length);
for (let i = 0; i < 4; i++) {
  let ns = (x) =>
    x.notes
      .filter((n) => n.v === i)
      .map((n) => [n.t / 10080, n.m, n.d / 10080]);
  let a = ns(s),
    b = ns(r);
  if (JSON.stringify(a) !== JSON.stringify(b)) throw Error("逐音对照失败 " + i);
  console.log(
    i,
    a.length,
    b.length,
    a
      .flatMap((n, j) => (String(n) === String(b[j]) ? [] : [[n, b[j]]]))
      .slice(0, 6),
  );
}
