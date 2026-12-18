import { pdf } from "../../src/pdf.ts";
import { events, Q, bar } from "../../src/core.ts";
import fs from "node:fs";
for (let f of [process.env.ONE, process.env.TWO]) {
  let s = pdf(fs.readFileSync(f), "test", undefined, false);
  console.log(
    s.key,
    s.tempo,
    s.bars.length - 1,
    s.issues.slice(0, 8),
    s.notes.length,
    events(s).length,
  );
  let ref = JSON.parse(
    fs.readFileSync(
      f == process.env.ONE
        ? "../../tests/reference/score.json"
        : "../../tests/reference/raw.json",
    ),
  );
  for (let [v, a] of Array.from("SATB").entries()) {
    let ns = s.notes.filter((n) => n.v === v),
      rs = (ref.tracks || ref)[a];
    let bad = ns.filter((n, i) => {
      let r = rs[i];
      return (
        !r ||
        n.m !== (r.m ?? r.midi) ||
        n.t / Q !== (r.beat ?? r.t / 4) ||
        n.d / Q !== (r.duration ?? r.length / 4)
      );
    });
    if (ns.length !== rs.length || bad.length) throw Error(a + " 分谱回归失败");
    if (events(s).length !== (f === process.env.ONE ? 272 : 1478))
      throw Error("起音数回归失败");
    console.log(
      a,
      ns.length,
      rs.length,
      bad.length,
      bad.slice(0, 1),
      ns.filter((n) => n.tie).map((n) => bar(s, n.t) + 1),
    );
  }
}
