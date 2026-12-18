// 参数化构造 MusicXML，独立计算期望的音高和起止时间
export function xml(i: number) {
  let parts = "",
    list = "",
    expected: number[][] = [];
  const div = [2, 3, 4, 6, 8][i % 5],
    beats = 2 + (i % 3);
  for (let j = 0; j < 4; j++) {
    const id = "P" + j;
    list +=
      '<score-part id="' +
      id +
      '"><part-name>' +
      id +
      "</part-name></score-part>";
    parts += '<part id="' + id + '">';
    for (let b = 0; b < 4; b++) {
      parts +=
        '<measure number="' +
        (b + 1) +
        '"><attributes><divisions>' +
        div +
        "</divisions><time><beats>" +
        beats +
        "</beats><beat-type>4</beat-type></time><transpose><chromatic>" +
        -j +
        "</chromatic></transpose></attributes>";
      for (let a = 0; a < beats; a++) {
        const n = (i + j + b + a) % 7,
          alter = ((a + b + i) % 3) - 1,
          rest = (b + j + i) % 5 === 0;
        const len = a === 0 ? div : 1;
        for (let k = 0; k < len; k++) {
          const text = rest
            ? "<rest/>"
            : "<pitch><step>" +
              "CDEFGAB"[n] +
              "</step><alter>" +
              alter +
              "</alter><octave>4</octave></pitch>";
          parts +=
            "<note>" + text + "<duration>" + div / len + "</duration></note>";
          expected.push([
            j,
            (b * beats + a) * 10080 + k * (10080 / len),
            rest ? 0 : [60, 62, 64, 65, 67, 69, 71][n] + alter - j,
            10080 / len,
          ]);
        }
      }
      parts += "</measure>";
    }
    parts += "</part>";
  }
  return {
    xml:
      "<score-partwise><part-list>" +
      list +
      "</part-list>" +
      parts +
      "</score-partwise>",
    expected,
  };
}
