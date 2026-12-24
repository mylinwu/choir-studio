import { Q, type Score } from "./core";
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const steps = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const lengths = ["whole", "half", "quarter", "eighth", "16th", "32nd", "64th"];
// Reconstruct a practice edition when the performance has no matching original notation.
export function notation(s: Score, only = -1) {
  const tracks = s.voices
    .map((_, i) => i)
    .filter((v) => only < 0 || only === v);
  let xml =
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>';
  for (const v of tracks)
    xml +=
      '<score-part id="P' +
      v +
      '"><part-name>' +
      escape(s.voices[v]) +
      "</part-name></score-part>";
  xml += "</part-list>";
  for (const v of tracks) {
    const ns = s.notes
      .filter((n) => n.v === v && n.m)
      .sort((a, b) => a.t - b.t || b.m - a.m);
    const bass = ns.filter((n) => n.m < 58).length > ns.length / 2;
    xml += '<part id="P' + v + '">';
    let pos = 0;
    for (let b = 0; b < s.bars.length - 1; b++) {
      const start = s.bars[b],
        end = s.bars[b + 1];
      const [a, d] = (
        s.meters?.findLast((m) => m.t <= start)?.value || s.meter
      ).split("/");
      xml += '<measure number="' + (b + 1) + '">';
      if (!b || s.meters?.some((m) => m.t === start))
        xml +=
          "<attributes><divisions>" +
          Q +
          "</divisions><time><beats>" +
          a +
          "</beats><beat-type>" +
          d +
          "</beat-type></time>" +
          (!b
            ? "<clef><sign>" +
              (bass ? "F" : "G") +
              "</sign><line>" +
              (bass ? 4 : 2) +
              "</line></clef>"
            : "") +
          "</attributes>";
      let t = start,
        prev = -1;
      // Include generated rests in the same sequence as sounding notes.
      // Mark only complete groups, even after edits or a clipped pickup.
      const entries: {
        at: number;
        m: number;
        dur: number;
        chord?: boolean;
        held?: boolean;
        more?: boolean;
        backup?: number;
      }[] = [];
      while (pos < ns.length && ns[pos].t + ns[pos].d <= start) pos++;
      for (let i = pos; i < ns.length && ns[i].t < end; i++) {
        const n = ns[i],
          x = Math.max(n.t, start),
          y = Math.min(n.t + n.d, end);
        if (x >= y) continue;
        if (x > t) entries.push({ at: t, m: 0, dur: x - t });
        entries.push({
          at: x,
          m: n.m,
          dur: y - x,
          chord: prev === x,
          backup: x < t && prev !== x ? t - x : 0,
          held: n.t < start || !!ns[i - 1]?.tie,
          more: n.t + n.d > end || n.tie,
        });
        if (prev !== x) t = y;
        prev = x;
      }
      if (t < end) entries.push({ at: t, m: 0, dur: end - t });
      let groupEnd = -1;
      for (const [index, entry] of entries.entries()) {
        const { at, m, dur, chord, held, more, backup } = entry;
        if (backup)
          xml += "<backup><duration>" + backup + "</duration></backup>";
        const i = m % 12,
          alter = [1, 3, 6, 8, 10].includes(i);
        if (
          v === s.pianoTrack &&
          s.pianoStyle === "triplet" &&
          !chord &&
          index > groupEnd &&
          (at - start) % (3 * dur) === 0 &&
          lengths.some((_, k) => dur * 3 === (8 * Q) / 2 ** k) &&
          [1, 2].every((step) => {
            const next = entries[index + step];
            return (
              next?.dur === dur && !next.chord && next.at === at + step * dur
            );
          })
        )
          groupEnd = index + 2;
        const triplet = index <= groupEnd;
        let tuplet = "";
        if (index === groupEnd - 2) tuplet = '<tuplet type="start"/>';
        if (index === groupEnd) tuplet = '<tuplet type="stop"/>';
        const written = triplet ? dur * 1.5 : dur;
        let type = 0,
          dot = false,
          err = Infinity;
        lengths.forEach((_, k) => {
          for (const j of [false, true]) {
            const diff = Math.abs(written - ((j ? 6 : 4) * Q) / 2 ** k);
            if (diff < err) {
              type = k;
              dot = j;
              err = diff;
            }
          }
        });
        xml +=
          "<note>" +
          (chord ? "<chord/>" : "") +
          (m
            ? "<pitch><step>" +
              "CDEFGAB"[steps[i]] +
              "</step>" +
              (alter ? "<alter>1</alter>" : "") +
              "<octave>" +
              (Math.floor(m / 12) - 1) +
              "</octave></pitch>"
            : "<rest/>") +
          "<duration>" +
          dur +
          "</duration>" +
          (held ? '<tie type="stop"/>' : "") +
          (more ? '<tie type="start"/>' : "") +
          "<type>" +
          lengths[type] +
          "</type>" +
          (dot ? "<dot/>" : "") +
          (triplet
            ? "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>"
            : "") +
          (held || more || tuplet
            ? "<notations>" +
              (held ? '<tied type="stop"/>' : "") +
              (more ? '<tied type="start"/>' : "") +
              tuplet +
              "</notations>"
            : "") +
          "</note>";
      }
      xml += "</measure>";
    }
    xml += "</part>";
  }
  return xml + "</score-partwise>";
}

export function correctInitialMeter(xml: string, meter: string) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) return xml;
  const [beats, unit] = meter.split("/");
  for (const part of doc.querySelectorAll("score-partwise > part")) {
    const measure = part.querySelector("measure");
    if (!measure) continue;
    let attributes = measure.querySelector("attributes");
    if (!attributes) {
      attributes = doc.createElement("attributes");
      measure.prepend(attributes);
    }
    const time = doc.createElement("time");
    for (const [name, value] of [
      ["beats", beats],
      ["beat-type", unit],
    ]) {
      const element = doc.createElement(name);
      element.textContent = value;
      time.append(element);
    }
    const previous = attributes.querySelector("time");
    if (previous) previous.replaceWith(time);
    else
      attributes.insertBefore(
        time,
        attributes.querySelector("staves, clef, transpose"),
      );
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    new XMLSerializer().serializeToString(doc.documentElement)
  );
}

// Keep the original melody's lyrics, key and articulation when adding a piano staff.
export function withPiano(score: Score) {
  const parser = new DOMParser();
  const original = parser.parseFromString(score.xml!, "application/xml");
  const piano = parser.parseFromString(
    notation(score, score.pianoTrack),
    "application/xml",
  );
  const list = original.querySelector("part-list");
  const description = piano.querySelector("score-part");
  const part = piano.querySelector("score-partwise > part");
  if (!list || !description || !part) return notation(score);
  description.id = part.id = "ChoirPiano";
  list.append(description);
  original.documentElement.append(part);
  // OSMD only treats strings starting with an XML declaration as score data.
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    new XMLSerializer().serializeToString(original.documentElement)
  );
}
