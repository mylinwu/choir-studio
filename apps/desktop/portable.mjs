import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
const dir = "dist/assets/";
const find = (name, ext) =>
  dir + fs.readdirSync(dir).find((x) => x.startsWith(name) && x.endsWith(ext));
const bundle = async (entry) =>
  (
    await build({
      entryPoints: [find(entry, ".js")],
      bundle: true,
      format: "esm",
      target: "es2022",
      write: false,
      platform: "browser",
    })
  ).outputFiles[0].text;
const base = (file) => fs.readFileSync(file).toString("base64");
const worker = (await bundle("engine.worker-"))
  .replaceAll("import.meta.url", '"file:///worker.js"')
  .replace(/export \{[^}]*\};\s*$/, "");
const client = await bundle("index-");
const css = fs.readFileSync(find("index-", ".css"), "utf8");
const logo = "data:image/png;base64," + base("public/logo.png");
let script = client
  .replace(
    /new URL\("\.\.\/logo.png", import.meta.url\).href/g,
    "globalThis.logo",
  )
  .replace(
    /new URL\("" \+ new URL\("engine.worker-.*?\.js", import.meta.url\).href, import.meta.url\)/g,
    "globalThis.workerURL",
  )
  .replace(
    /new URL\("\.\/piano.bin", location.href\).href/g,
    "globalThis.bank",
  );
script = script.replace(
  'new Worker(globalThis.workerURL, { type: "module" })',
  "new Worker(globalThis.workerURL)",
);
if (
  /new URL\("engine.worker-|\.\/piano.bin|fetch\("\.\/example|\.\.\/logo.png/.test(
    script,
  )
)
  throw Error("浏览器资源替换未完成");
const prefix =
  'globalThis.$libmupdf_wasm_Module={locateFile:()=>"" ,wasmBinary:Uint8Array.from(atob("' +
  base(find("mupdf-", ".wasm")) +
  '"),ch=>ch.charCodeAt(0))};\n';
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Choir Studio · 离线版</title><link rel="icon" href="${logo}"><style>body{margin:0}${css}</style><div id="app"></div><script>
function url(data,type){return URL.createObjectURL(new Blob([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))],{type}))}
globalThis.logo="${logo}"
globalThis.bank="data:application/octet-stream;base64,${base("public/piano.bin")}"
globalThis.workerURL=url("${Buffer.from(prefix + "self.addEventListener(\u0027error\u0027,e=>postMessage({error:String(e.message)}));" + worker).toString("base64")}","text/javascript")
import(url("${Buffer.from(script).toString("base64")}","text/javascript"))
</script></html>`;
const output = path.resolve(process.argv[2] || "../../.artifacts/web/ChoirStudio-Offline.html");
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, html);
console.log("离线网页：" + output);
