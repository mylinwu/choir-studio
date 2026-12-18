import { pdf } from "./src/pdf.ts";
import { zipSync, strToU8 } from "fflate";
import fs from "node:fs";
for (let [i, f] of process.argv.slice(2).entries()) {
  const s = pdf(fs.readFileSync(f), i ? "Hallelujah" : "我家乃在天");
  fs.writeFileSync(
    "../../resources/examples/example" + i + ".choir",
    zipSync({
      "manifest.json": strToU8('{"version":1}'),
      "score.json": strToU8(JSON.stringify(s)),
      "corrections.json": strToU8("null"),
    }),
  );
}
