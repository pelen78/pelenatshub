import { blocks, norm, limit, history } from "./engine.js";
const str = (v) =>
  String(
    v?.result ?? v?.richText?.map((x) => x.text).join("") ?? v?.text ?? v ?? "",
  ).trim();
export function parse(sheet, type) {
  let rows = [];
  if (sheet.rowCount > 5000 || sheet.columnCount > 500)
    throw Error("Choose a smaller worksheet.");
  sheet.eachRow((row, num) => {
    let a = Array.from({ length: Math.min(sheet.columnCount, 80) }, (_, i) =>
      str(row.getCell(i + 1).value),
    );
    a.num = num;
    rows.push(a);
  });
  if (type === "sections") {
    let i = rows.findIndex(
      (r) =>
        r.map(norm).includes("teacher") && r.map(norm).includes("course name"),
    );
    if (i < 0)
      throw Error("Select a Section List sheet with Course Name and Teacher.");
    let keys = rows[i].map(norm),
      pos = ["course name", "teacher", "meeting time", "size"].map((k) =>
        keys.indexOf(k),
      );
    if (pos.includes(-1))
      throw Error("Expected Course Name, Teacher, Meeting Time and Size.");
    return rows
      .slice(i + 1)
      .map((r) => {
        let [course, teacher, time, n] = pos.map((k) => r[k]);
        return {
          course,
          teacher,
          time: time.toUpperCase().replace(/\s/g, ""),
          size: /^\d+$/.test(n) ? +n : null,
          row: r.num,
          code: r[keys.indexOf("course")] || "",
          term: r[keys.indexOf("term")] || "",
          room: "",
          lock: false,
        };
      })
      .filter((s) => s.course || s.teacher);
  }
  let i = rows.findIndex((r) => blocks.every((b) => r.includes(b)));
  if (i < 0) throw Error("Select a Room Usage sheet with blocks A through G.");
  let header = rows[i],
    col = header.findIndex((x) => /^room|^sal[oó]n/i.test(x)),
    dc = header.findIndex((x) => /^(desks|escritorios)$/i.test(x));
  if (col < 0) throw Error("Missing Room column.");
  let rooms = [],
    prev = [];
  for (let r of rows.slice(i + 1)) {
    let m = r[col].match(/^(.+?)\s*\((\d+)\)$/);
    if (!m) continue;
    let id = m[1].trim(),
      cap = +m[2],
      desks = r[dc]?.match(/\d+/g)?.reduce((n, s) => n + +s, 0) ?? null;
    if (rooms.some((a) => a.id === id)) throw Error("Duplicate room " + id);
    rooms.push({
      id,
      cap,
      desks,
      active:
        sheet.getCell(r.num, dc + 1).note !== "Unavailable" &&
        cap > 0 &&
        desks !== 0 &&
        (!/^SAC$/i.test(id) || desks != null),
    });
    for (let b of blocks) {
      let value = r[header.indexOf(b)];
      if (!value) continue;
      for (let line of value.split(/\n\s*\n/)) {
        let parts = line.match(
          /^(.+?)\s*\((\d+|\?)\)\s*(?:-\s*)?(?:\[[^\]]+\]\s*)?(.+)$/s,
        );
        if (!parts)
          throw Error(
            "Check room " +
              id +
              ", block " +
              b +
              ". Expected Teacher (size) - Course.",
          );
        prev.push({
          room: id,
          teacher: parts[1].trim(),
          course: parts[3].trim(),
          block: b,
        });
      }
    }
  }
  if (!rooms.length)
    throw Error("Room names need capacities, for example K1(22).");
  return { rooms, prev };
}
export async function pdfRows(file) {
  const pdf = await import("./pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "./pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  const doc = await pdf.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
    }).promise,
    result = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      let lines = new Map();
      for (let t of (await (await doc.getPage(n)).getTextContent()).items) {
        if (!t.str?.trim()) continue;
        let y = Math.round(t.transform[5]);
        if (!lines.has(y)) lines.set(y, []);
        lines.get(y).push(t);
      }
      for (let items of lines.values()) {
        let line = items
          .sort((a, b) => a.transform[4] - b.transform[4])
          .map((t) => t.str.trim())
          .join(" ");
        let m = line.match(
          /^(.+?)\s+(\d{3,4})\s+(\d{2})\s+(.+?)\s+([A-G][1-4]+)\b/,
        );
        if (m)
          result.push({
            course: m[1],
            teacher: m[4]
              .replace(/\s+[A-Z]\d+[A-Z]?$/i, "")
              .split(";")[0]
              .trim(),
            time: m[5],
            code: m[2],
          });
      }
    }
  } finally {
    await doc.destroy();
  }
  if (!result.length)
    throw Error(
      "No readable Course Section List found. Use the text PDF sorted by time.",
    );
  return result;
}
export function compare(sections, rows) {
  if (!rows.length) return [];
  let list = [...rows],
    diff = [];
  for (let s of sections) {
    let choices = list.filter(
      (t) => norm(t.course) === norm(s.course) && t.time === s.time,
    );
    let found =
      choices.find((t) => norm(s.teacher).includes(norm(t.teacher))) ||
      choices[0];
    if (!found) diff.push({ s, msg: "Excel only" });
    else {
      list.splice(list.indexOf(found), 1);
      if (!norm(s.teacher).includes(norm(found.teacher)))
        diff.push({ s, msg: "PDF teacher: " + found.teacher });
    }
  }
  return diff.concat(list.map((t) => ({ t, msg: "PDF only" })));
}
export function save(blob, name) {
  let a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
export async function exportPlan(p) {
  let book = new ExcelJS.Workbook(),
    g = book.addWorksheet("Room Usage SEM " + p.sem, {
      views: [{ state: "frozen", xSplit: 2, ySplit: 4, showGridLines: false }],
      pageSetup: {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        paperSize: 8,
      },
    });
  const navy = "FF10355C",
    blue = "FF175886",
    green = "FF076857",
    white = "FFFFFFFF",
    ink = "FF173652",
    mist = "FFE8F1F8",
    amber = "FFFED79A";
  function paint(c, bg, fg = ink, bold = false, size = 10) {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    c.font = { name: "Calibri", size, bold, color: { argb: fg } };
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    c.border = {
      bottom: { style: "thin", color: { argb: "FFD4E2EB" } },
      right: { style: "thin", color: { argb: white } },
    };
  }
  function band(i, l, h, v, bg, fg, size) {
    g.mergeCells(i, l, i, h);
    let c = g.getCell(i, l);
    c.value = v;
    paint(c, bg, fg, true, size);
  }
  [16, 12, ...blocks.map(() => 23), 11, 11].forEach(
    (v, i) => (g.getColumn(i + 1).width = v),
  );
  band(1, 1, 2, "ATS", navy, white, 16);
  band(1, 3, 9, "The American School of Tampico", navy, white, 16);
  band(1, 10, 11, "HIGH SCHOOL", navy, white);
  band(2, 1, 2, "SEMESTER " + p.sem, "FFB12B42", white);
  band(2, 3, 9, "Classroom Assignments by Block", blue, white, 13);
  band(2, 10, 11, p.year, green, white);
  band(3, 1, 2, "Assigned Class", "FFDAF1EB", green);
  band(
    3,
    3,
    9,
    "Class size in parentheses. Brackets indicate meeting days.",
    mist,
    ink,
  );
  band(3, 10, 11, "Review enrollment", amber, ink);
  [32, 26, 24, 27].forEach((h, i) => (g.getRow(i + 1).height = h));
  function headings(sheet, n, labels) {
    labels.forEach((v, i) => {
      let c = sheet.getCell(n, i + 1);
      c.value = v;
      paint(c, navy, white, true);
    });
    sheet.getRow(n).height = 28;
  }
  headings(g, 4, ["Room (Seats)", "Desks", ...blocks, "Blocks", "Usage"]);
  p.rooms.forEach((r, k) => {
    let n = k + 5,
      row = g.getRow(n);
    row.height = 37;
    for (let j = 1; j <= 11; j++)
      paint(
        row.getCell(j),
        !r.active ? "FFE1E6EC" : j === 1 ? mist : white,
        ink,
        j === 1,
      );
    row.getCell(1).value = r.id + " (" + r.cap + ")";
    row.getCell(2).value = r.desks;
    if (!r.active) {
      row.getCell(2).note = "Unavailable";
      return;
    }
    let used = 0;
    blocks.forEach((b, i) => {
      let list = p.sections.filter((s) => s.room === r.id && s.time[0] === b);
      if (!list.length) return;
      used++;
      let c = row.getCell(i + 3);
      c.value = list
        .map(
          (s) =>
            s.teacher +
            " (" +
            s.size +
            ")" +
            (s.time.length > 1 && s.time.length < 5
              ? " [" + s.time.slice(1) + "]"
              : "") +
            "\n" +
            s.course,
        )
        .join("\n\n");
      row.height = Math.max(
        row.height,
        Math.max(...list.map((s) => (s.teacher.length > 17 ? 59 : 40))) *
          list.length +
          12 * (list.length - 1),
      );
      paint(
        c,
        list.some((s) => !s.size || s.size > limit(r)) ? amber : "FFDFF2EC",
        green,
        false,
        9,
      );
    });
    row.getCell(10).value = {
      formula: "COUNTA(C" + n + ":I" + n + ")",
      result: used,
    };
    row.getCell(11).value = { formula: "J" + n + "/7", result: used / 7 };
    row.getCell(11).numFmt = "0%";
  });
  let end = p.rooms.length + 4;
  for (let i = 0; i < 2; i++) {
    let n = end + 1 + i;
    band(n, 1, 2, i ? "Rooms in Use" : "Occupied Blocks", navy, white);
    g.getRow(n).height = 25;
    for (let j = 3; j <= 10; j++) {
      let l = String.fromCharCode(64 + j),
        c = g.getCell(n, j);
      paint(c, blue, white, true);
      c.value = {
        formula: i
          ? "IFERROR(" +
            l +
            (n - 1) +
            "/(COUNT(J5:J" +
            end +
            ")" +
            (j === 10 ? "*7" : "") +
            "),0)"
          : j === 10
            ? "SUM(C" + n + ":I" + n + ")"
            : "COUNTA(" + l + "5:" + l + end + ")",
      };
      if (i) c.numFmt = "0%";
    }
  }
  let all = p.sections.map((s) => [
    s.code,
    s.course,
    s.teacher,
    s.time,
    "SEM " + p.sem,
    s.room,
    s.size,
    history(s, p.prev).join(", "),
    s.room
      ? s.lock
        ? "Locked"
        : "Assigned"
      : s.status === "Include"
        ? "Unassigned"
        : s.status,
    s.room && s.size > limit(p.rooms.find((r) => r.id === s.room))
      ? "Confirm room capacity"
      : s.note || s.reason || (!s.size ? "Check enrollment" : ""),
  ]);
  function table(name, labels, rows, widths) {
    let t = book.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    headings(t, 1, labels);
    widths.forEach((v, i) => (t.getColumn(i + 1).width = v));
    rows.forEach((r, i) => {
      let row = t.addRow(r);
      row.height = 35;
      row.eachCell((c) => paint(c, i % 2 ? mist : white));
    });
    t.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: rows.length + 1, column: labels.length },
    };
  }
  for (let [name, list] of [
    ["Section List", all],
    ["Pending Review", all.filter((x) => !x[5] || !x[6] || x[9])],
    [
      "Room Changes",
      all.filter((x) => x[5] && x[7] && !x[7].split(", ").includes(x[5])),
    ],
  ])
    table(
      name,
      [
        "Course #",
        "Course Name",
        "Teacher",
        "Meeting Time",
        "Term",
        "Room",
        "Size",
        "Previous rooms",
        "Status",
        "Notes",
      ],
      list,
      [14, 21, 43, 18, 13, 13, 12, 23, 18, 44],
    );
  table(
    "Rules",
    ["Name", "Applies to", "Selection", "Blocks", "Rule", "Rooms"],
    p.rules.map((r) => [
      r.label,
      r.by,
      r.items.join(", "),
      r.blocks.join(", ") || "All",
      r.mode,
      r.rooms.join(", "),
    ]),
    [32, 18, 48, 22, 17, 36],
  );
  save(
    new Blob([await book.xlsx.writeBuffer()]),
    "ATS-" + p.year + "-SEM" + p.sem + ".xlsx",
  );
}

// ExcelJS expects unprefixed SpreadsheetML tags. Normalize only the affected XLSX parts.
export async function readBook(bytes) {
  let book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(bytes);
  } catch (error) {
    let zip = await JSZip.loadAsync(bytes);
    if (
      !(await zip.file("xl/workbook.xml").async("string")).includes(
        "<x:workbook",
      )
    )
      throw error;
    for (let f of zip.file(
      /^xl\/(?:workbook|sharedStrings|styles|worksheets\/sheet\d+)\.xml$/,
    )) {
      let xml = await f.async("string");
      zip.file(
        f.name,
        xml.replace(/(<\/?)x:/g, "$1").replace(/xmlns:x=/g, "xmlns="),
      );
    }
    book = new ExcelJS.Workbook();
    await book.xlsx.load(await zip.generateAsync({ type: "uint8array" }));
  }
  return book;
}
