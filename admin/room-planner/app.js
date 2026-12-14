import {
  generate,
  warning,
  limit,
  history,
  blocks,
  classify,
  conflict,
  applies,
} from "./engine.js";
import {
  readBook,
  parse,
  save,
  pdfRows,
  compare,
  exportPlan,
} from "./files.js";
const $ = (s) => document.querySelector(s),
  page = $("#page"),
  dlg = $("dialog");
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (k) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        k
      ],
  );
const ic = (name) => `<i data-lucide="${name}"></i>`;
const btn = (a, t, icon = "", cl = "", id = "") =>
  `<button type="button" data-act="${a}" data-id="${id}" class="${cl}">${icon ? ic(icon) : ""}${esc(t)}</button>`;
const options = (arr, value) =>
  arr
    .map((x) => `<option ${x === value ? "selected" : ""}>${esc(x)}</option>`)
    .join("");
const field = (label, k, v = "", type = "text", more = "") =>
  `<label class="field">${label}<input name="${k}" type="${type}" value="${esc(v)}" ${more}></label>`;
const select = (label, k, arr, v) =>
  `<label class="field">${label}<select name="${k}">${options(arr, v)}</select></label>`;
const check = (name, v, on, label = v) =>
  `<label class="check"><input type="checkbox" name="${name}" value="${esc(v)}" ${on ? "checked" : ""}>${esc(label)}</label>`;
const checks = (label, k, arr, values = []) =>
  `<fieldset><legend>${label}</legend><div class="checks">${arr.map((x) => check(k, x, values.includes(x))).join("")}</div></fieldset>`;
const uniq = (a) => [...new Set(a)].filter(Boolean).sort();
const blank = () => ({
  version: 1,
  year: "2026–2027",
  sem: "2",
  rules: [],
  sections: [],
  rooms: [],
  prev: [],
  files: {},
  pdf: [],
  ignored: [],
  generated: false,
});
let p = blank(),
  tab = "Files",
  filter = "All",
  query = "",
  dirty = false,
  notifyTimer,
  modalSave;
const icons = () => lucide.createIcons();
function toast(msg) {
  let el = $("#toast");
  el.textContent = msg;
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => (el.textContent = ""), 5500);
}
function modal(title, body, fn, action = "Save") {
  modalSave = fn;
  $("#modal").innerHTML =
    `<div class="bar"><h2>${esc(title)}</h2>${btn("close", "", "x", "ghost")}</div><div class="stack">${body}</div><p class="err" role="alert"></p><div class="bar">${btn("close", fn ? "Cancel" : "Close")}${fn ? `<button class="primary">${action}</button>` : ""}</div>`;
  if (!dlg.open) dlg.showModal();
  icons();
}
$("#form").onsubmit = (e) => {
  e.preventDefault();
  if (!modalSave) return;
  try {
    modalSave(new FormData(e.target));
    dlg.close();
    render();
  } catch (err) {
    $(".err").textContent = err.message;
  }
};
const error = (e) => {
  if (dlg.open) $(".err").textContent = e.message;
  else toast(e.message);
};
const S = () => p.sections,
  R = () => p.rooms;
const diffs = () =>
  compare(S(), p.pdf).filter((d) => !p.ignored.includes(key(d)));
const key = (d) =>
  JSON.stringify([d.s?.row, d.t, d.msg, d.s?.course, d.s?.time]);
function changed(reset = true) {
  dirty = true;
  if (reset) {
    p.generated = false;
    for (let s of S()) {
      if (!s.lock) s.room = "";
      s.reason = "";
    }
  }
}
function files() {
  const zone = (k, name, desc, icon, ext) =>
    `<label class="zone ${p.files[k] ? "ready" : ""}" data-drop="${k}"><span class="tile ${k}">${ic(p.files[k] ? "check" : icon)}</span><span><b>${name}</b>${k === "pdf" ? "<em>Optional</em>" : ""}<p>${esc(p.files[k] || desc)}</p></span><span class="btn">${p.files[k] ? "Replace" : "Browse"}</span><input class="sr" type="file" data-file="${k}" accept=".${ext}"></label>`;
  return `<div class="panel start"><div class="intro"><small>${p.demo ? "SAMPLE DATA" : "SEMESTER SETUP"}</small><h2>${p.demo ? "Explore a sample plan" : "Plan your classrooms"}</h2><p>Import your sections and last semester’s rooms. Set annual rules and generate a schedule for blocks A–G.</p>${btn("demo", "Try a sample plan", "play", "ghost")}<img src="campus.svg" alt=""></div>
 <div class="pad"><div class="pair">${field("School year", "year", p.year, "text", 'maxlength="24"')}${select("Semester", "sem", ["1", "2"], p.sem)}</div>
 ${zone("sections", "Section List", "New semester · Excel (.xlsx)", "file-spreadsheet", "xlsx")}
 ${zone("rooms", "Room Usage", "Previous semester · Excel (.xlsx)", "school", "xlsx")}
 ${zone("pdf", "Admin Schedule", "Compare teacher and block changes · PDF", "file-text", "pdf")}
 ${p.pdf.length ? `<div class="flex">${btn("pdf", diffs().length + " differences", "scan-search", "ghost")}${btn("clearPDF", "Remove PDF", "", "danger ghost")}</div>` : ""}
 <div class="bar"><span class="muted">${S().length || R().length ? S().length + " sections · " + R().filter((r) => r.active).length + " active rooms" : "Drop files above or browse"}</span>${btn("next", "Review setup", "arrow-right", "primary")}</div></div></div>`;
}
function empty(t, msg, a = "Files", label = "Import files") {
  return `<div class="panel empty"><h2>${t}</h2><p>${msg}</p>${btn("tab", label, "arrow-right", "primary", a)}</div>`;
}
function table(headers, rows, cls = "") {
  return `<div class="panel scroll"><table class="${cls}"><thead><tr>${headers.map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}
function grid() {
  if (!p.generated)
    return empty(
      "Ready to assign rooms?",
      "Check the room catalog and rules before generating your schedule. Locked sections will keep their room.",
      "Rules",
      "Review rules",
    );
  let assigned = S().filter((s) => s.room),
    pending = S().filter(
      (s) => s.status !== "Separate" && (!s.room || warning(s, R())),
    ),
    kept = assigned.filter((s) => s.old?.includes(s.room)),
    active = R().filter((r) => r.active);
  return `<div class="bar"><div class="numbers">${[
    [assigned.length, "Assigned"],
    [kept.length, "Previous room"],
    [pending.length, "To review"],
    [active.length, "Active rooms"],
  ]
    .map(([n, t]) => `<span><b>${n}</b>${t}</span>`)
    .join(
      "",
    )}</div>${btn("export", "Export Excel", "download", "primary")}</div>
 ${pending.length ? `<div class="alert warn">Check flagged enrollments, unmatched courses and unassigned sections. ${btn("pending", "Review sections", "arrow-right", "ghost")}</div>` : ""}
 <div class="bar"><p>Choose a class to move or lock it. Numbers in parentheses show enrollment.</p>${btn("compare", "Previous semester", "columns-2")}</div>
 ${table(
   ["Room", ...blocks, "Usage"],
   R().map((r) => {
     let used = 0;
     let cells = blocks
       .map((b) => {
         let list = assigned.filter((s) => s.room === r.id && s.time[0] === b);
         if (list.length) used++;
         return `<td>${list.map((s) => `<button class="slot ${warning(s, R()) ? "warn" : ""}" data-act="edit" data-id="${S().indexOf(s)}">${s.lock ? ic("lock-keyhole") : ""} ${esc(s.teacher)} (${s.size})<span>${esc(s.course)} ${esc(warning(s, R()))} ${s.time.length < 5 ? esc(s.time) : ""}</span></button>`).join("")}</td>`;
       })
       .join("");
     return `<tr class="${r.active ? "" : "off"}"><td><b>${esc(r.id)}</b><span>${r.active ? limit(r) + " seats" : "Closed"}</span></td>${cells}<td>${r.active ? Math.round((100 * used) / 7) + "%" : "—"}</td></tr>`;
   }),
   "matrix",
 )}`;
}
function sections() {
  let rows = [];
  S().forEach((s, i) => {
    let old = history(s, p.prev),
      status = s.room
        ? s.lock
          ? "Locked"
          : "Assigned"
        : s.status === "Include"
          ? p.generated
            ? "Unassigned"
            : "Ready"
          : s.status;
    if (
      query &&
      ![s.teacher, s.course, s.time, s.room]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase())
    )
      return;
    if (
      filter !== "All" &&
      !(filter === "Needs review"
        ? (!s.room &&
            s.status !== "Separate" &&
            (p.generated || s.status === "Review")) ||
          (s.status !== "Separate" && warning(s, R()))
        : filter === "Moved"
          ? s.room && old.length && !old.includes(s.room)
          : filter === status)
    )
      return;
    rows.push(
      `<tr><td><strong>${esc(s.course)}</strong><span>${esc(s.code)}</span></td><td>${esc(s.teacher)}</td><td>${esc(s.time)}</td><td>${s.size ?? "?"}</td><td>${esc(old.join(", ") || "—")}</td><td><b>${esc(s.room || "—")}</b></td><td><b class="badge ${s.room ? "mint" : s.status === "Review" || s.reason ? "warn" : ""}">${esc(status)}</b><span>${esc(s.reason || warning(s, R()) || (s.status === "Review" ? "No course match" : ""))}</span></td><td>${btn("edit", "Edit", "pencil", "", i)}</td></tr>`,
    );
  });
  return rows.length
    ? table(
        [
          "Course",
          "Teacher",
          "Block",
          "Size",
          "Previous",
          "Room",
          "Status",
          "",
        ],
        rows,
      )
    : empty(
        "No matching sections",
        "Try a different search or filter.",
        "Sections",
        "Show all",
      );
}
function sectionPage() {
  return `<div class="bar"><div class="flex"><input class="search" placeholder="Search teachers or classes" aria-label="Search" value="${esc(query)}"><select aria-label="Filter" id="filter">${options(["All", "Needs review", "Ready", "Assigned", "Moved", "Locked", "Separate"], filter)}</select></div><div class="flex">${p.pdf.length ? btn("pdf", "PDF review (" + diffs().length + ")", "scan-search") : ""}${btn("edit", "Add section", "plus", "", "-1")}</div></div><div id="results">${sections()}</div>`;
}
function roomsPage() {
  return `<div class="bar"><p>The lower of seat capacity and desk count sets the limit. Confirm missing desk counts.</p>${btn("room", "Add room", "plus", "", -1)}</div>${table(
    ["Room", "Capacity", "Desks", "Usable seats", "Availability", ""],
    R().map(
      (r, i) =>
        `<tr><td><strong>${esc(r.id)}</strong></td><td>${r.cap}</td><td>${r.desks ?? "Unknown"}</td><td>${r.active ? limit(r) : 0}</td><td>${r.active ? "Available" : "Closed"}</td><td>${btn("room", "Edit", "pencil", "", i)}</td></tr>`,
    ),
  )}`;
}
function rulesPage() {
  return `<div class="bar"><div><h2>Annual rules</h2><p>Required rules come first. Preferences guide the choice of available rooms.</p></div>${btn("rule", "New rule", "plus", "primary", -1)}</div>
 <div class="panel">${p.rules.map((r, i) => `<div class="list"><div class="bar"><h3>${esc(r.label)} <span class="badge ${r.mode === "Prefer" ? "mint" : ""}">${r.mode === "Prefer" ? "Preference" : "Required"}</span></h3><div class="flex">${btn("rule", "Edit", "pencil", "", i)}${btn("deleteRule", "Delete", "trash-2", "danger", i)}</div></div><p>${esc(r.items.join(", ") || "All classes")} · ${esc(r.blocks.join(", ") || "All blocks")}</p><strong>${esc(r.mode + " " + r.rooms.join(", "))}</strong> · ${S().filter((s) => applies(r, s)).length} matches</div>`).join("") || `<div class="empty"><h3>No custom rules yet</h3><p>For example, select the math teachers and the rooms they can use. To close a room for one block, choose all classes and exclude that room for that block.</p></div>`}</div>
 <div class="bar" style="margin-top:18px"><p>Capacity, room conflicts and teacher overlaps are always checked.</p>${btn("generate", "Generate schedule", "sparkles", "primary")}</div>`;
}
function render() {
  let count = diffs().length;
  $("#tools").innerHTML =
    btn("open", "Open plan", "folder-open") +
    (S().length || R().length
      ? btn("save", "Save plan", "save") +
        btn("new", "New term", "calendar-plus")
      : "") +
    (tab !== "Files" && tab !== "Rules" && S().length && R().length
      ? btn("generate", "Generate", "sparkles", "primary")
      : "");
  $("nav").innerHTML = ["Files", "Sections", "Rooms", "Rules", "Schedule"]
    .map(
      (t, i) =>
        `<button data-act="tab" data-id="${t}" class="${tab === t ? "on" : ""}">${ic(["folder-input", "list", "door-open", "sliders-horizontal", "calendar-days"][i])}${t}${i > 0 && i < 4 ? `<span class="badge">${[0, S().length, R().length, p.rules.length][i]}</span>` : ""}</button>`,
    )
    .join("");
  page.innerHTML =
    (tab !== "Files"
      ? `<div class="bar"><small>${p.demo ? "SAMPLE · " : ""}${esc(p.year)} &nbsp; SEMESTER ${esc(p.sem)}</small><div class="flex">${count ? btn("pdf", count + " PDF changes", "scan-search", "warn") : ""}</div></div>`
      : "") +
    (tab === "Files"
      ? files()
      : tab === "Rooms"
        ? roomsPage()
        : tab === "Sections"
          ? sectionPage()
          : tab === "Rules"
            ? rulesPage()
            : grid());
  icons();
}

function go(t) {
  tab = t;
  filter = "All";
  query = "";
  render();
}
function ensure(ok, msg) {
  if (!ok) throw Error(msg);
}
function room(i) {
  const r = R()[i] || { id: "", cap: 20, desks: 20, active: true };
  modal(
    "Room details",
    field("Room", "name", r.id, "text", i < 0 ? "required" : "readonly") +
      `<div class="pair">${field("Seat capacity", "cap", r.cap, "number", "min=0 required")}${field("Desks available", "desks", r.desks ?? "", "number", "min=0")}</div>` +
      check("active", "yes", r.active, "Available this semester"),
    (f) => {
      let id = f.get("name").trim().toUpperCase();
      ensure(
        id &&
          !/[()]/.test(id) &&
          !R().some((x, k) => i !== k && x.id.toUpperCase() === id),
        "Choose a unique room name without parentheses.",
      );
      let v = {
        id: i < 0 ? id : r.id,
        cap: +f.get("cap"),
        desks: f.get("desks") === "" ? null : +f.get("desks"),
        active: f.has("active"),
      };
      ensure(!v.active || limit(v) > 0, "Active rooms need seats.");
      if (i < 0) R().push(v);
      else Object.assign(r, v);
      changed();
    },
  );
}
function rule(i) {
  let r = p.rules[i] || {
    label: "",
    by: "Teacher",
    items: [],
    blocks: [],
    rooms: [],
    mode: "Only",
  };
  ensure(R().length, "Import rooms first.");
  let targets = (by) =>
    by === "All"
      ? ""
      : checks(
          by === "Teacher" ? "Select teachers" : "Select courses",
          "items",
          uniq([
            ...S().map((s) => (by === "Teacher" ? s.teacher : s.course)),
            ...(by === r.by ? r.items : []),
          ]),
          r.items,
        );
  modal(
    "Room rule",
    field(
      "Rule name",
      "label",
      r.label,
      "text",
      'required placeholder="e.g. Math classrooms"',
    ) +
      `<div class="pair">${select("Apply to", "by", ["Teacher", "Course", "All"], r.by)}${select("Room policy", "mode", ["Only", "Exclude", "Prefer"], r.mode)}</div><p class="muted">Only and Exclude are mandatory. Prefer is flexible. Rules do not change a section’s inclusion status.</p><div id="targets">${targets(r.by)}</div>` +
      checks("Blocks · leave empty for all", "blocks", blocks, r.blocks) +
      checks(
        "Rooms",
        "rooms",
        R().map((x) => x.id),
        r.rooms,
      ),
    (f) => {
      let v = {
        label: f.get("label").trim(),
        by: f.get("by"),
        mode: f.get("mode"),
        items: f.getAll("items"),
        blocks: f.getAll("blocks"),
        rooms: f.getAll("rooms"),
      };
      ensure(
        v.label && v.rooms.length && (v.by === "All" || v.items.length),
        "Enter a name, target and rooms.",
      );
      if (i < 0) p.rules.push(v);
      else p.rules[i] = v;
      changed();
    },
  );
  $("[name=by]").onchange = (e) =>
    ($("#targets").innerHTML = targets(e.target.value));
}
function edit(i, t) {
  let s = S()[i] || {
    course: t?.course || "",
    teacher: "",
    time: t?.time || "A1234",
    size: null,
    status: "Include",
    code: t?.code || "",
    row: Math.max(1, ...S().map((s) => s.row)) + 1,
  };
  modal(
    i < 0 ? "New section" : "Edit section",
    field("Course", "course", s.course, "text", "required") +
      field(
        "Teacher",
        "teacher",
        s.teacher,
        "text",
        'required list="teachers"',
      ) +
      `<datalist id="teachers">${options(uniq(S().map((s) => s.teacher)))}</datalist><div class="pair">${field("Meeting time", "time", s.time, "text", "required pattern=[A-Ga-g][1-4]{0,4}")}${field("Class size", "size", s.size ?? "", "number", "min=0")}</div><div class="pair">${select("Planning status", "status", ["Include", "Review", "Separate"], s.status)}${select(
        "Room",
        "room",
        [
          "Automatic",
          ...R()
            .filter((r) => r.active)
            .map((r) => r.id),
        ],
        s.room || "Automatic",
      )}</div>` +
      check("lock", "yes", s.lock, "Lock this room when regenerating") +
      check(
        "exception",
        "yes",
        !!s.exception,
        "Flag a seat shortage for review (locked rooms only)",
      ) +
      field("Review note", "note", s.note || "") +
      `${i >= 0 ? btn("remove", "Remove section", "trash-2", "danger", i) : ""}<p class="muted">Use A1234 for a full block or A13 for days 1 and 3. Separate classes stay outside the room grid. To release a room, choose Automatic.</p>`,
    (f) => {
      let v = {
        ...s,
        manual: true,
        course: f.get("course").trim(),
        teacher: f.get("teacher").trim(),
        time: f.get("time").toUpperCase(),
        size: f.get("size") === "" ? null : +f.get("size"),
        status: f.get("status"),
        room: f.get("room") === "Automatic" ? "" : f.get("room"),
        lock: f.has("lock"),
        reason: "",
      };
      if (v.status !== "Include") {
        v.room = "";
        v.lock = false;
      }
      ensure(!v.lock || v.room, "Select a room to lock.");
      ensure(v.course && v.teacher, "Enter a course and teacher.");
      v.note = f.get("note").trim();
      delete v.exception;
      if (v.room) {
        let room = R().find((r) => r.id === v.room);
        if (v.lock && f.has("exception") && room && limit(room) < v.size)
          v.exception = v.room + ":" + v.size + ":" + limit(room);
        let why = conflict(
          { ...p, sections: S().filter((x) => x !== s) },
          v,
          v.room,
        );
        ensure(!why, why + ". Choose another room or Automatic.");
      }
      v.old = history(v, p.prev);
      if (i < 0) S().push(v);
      else S()[i] = v;
      if (v.status === "Include" && !v.room)
        v.reason = "Generate or assign a room";
      changed(false);
    },
  );
}
function pdfReview() {
  let list = diffs();
  modal(
    "Admin schedule check",
    `<p>Compare courses, blocks and teacher surnames. The PDF has no enrollment. Edit the Excel row or keep it as imported.</p>` +
      list
        .map(
          ({ s, t, msg }, i) =>
            `<div><b>${esc((s || t).course + " · " + (s || t).time + " · " + (s || t).teacher)}</b><p>${esc(msg)}</p><div class="flex">${btn("diffEdit", s ? "Edit row" : "Add section", "pencil", "", i)}${btn("ignore", s ? "Keep Excel" : "Ignore", "", "", i)}</div></div>`,
        )
        .join("") +
      (list.length ? "" : "<p>No unresolved differences.</p>"),
  );
}
function accept(type, ws, name) {
  let result = parse(ws, type);
  if (type === "sections") {
    ensure(result.length, "This worksheet has no classes.");
    p.sections = result;
    let terms = uniq(result.map((s) => s.term));
    if (terms.length === 1 && /^SEM\s*[12]$/i.test(terms[0]))
      p.sem = terms[0].slice(-1);
  } else {
    ensure(
      !S().some((s) => s.lock && !result.rooms.some((r) => r.id === s.room)),
      "Unlock rooms missing from the replacement catalog before importing.",
    );
    Object.assign(p, result);
  }
  p.files[type] = name;
  for (let s of S()) if (!s.lock && !s.manual) s.status = classify(s, p.prev);
  p.ignored = [];
  changed();
  render();
  toast(
    type === "rooms"
      ? R().length + " rooms loaded"
      : S().length + " sections loaded",
  );
}
async function upload(file, type) {
  if (!file) return;
  if (p.demo) throw Error("Start a new term to replace the sample plan.");
  ensure(file.size < 25e6, "Use a file smaller than 25 MB.");
  if (
    p.files[type] &&
    !confirm(
      "Replace the current file and reset automatic assignments? Save a copy first to keep your changes.",
    )
  )
    return;
  if (type === "pdf") {
    p.pdf = await pdfRows(file);
    p.files.pdf = file.name;
    p.ignored = [];
    changed(false);
    render();
    pdfReview();
    return;
  }
  const book = await readBook(await file.arrayBuffer());
  if (book.worksheets.length === 1) accept(type, book.worksheets[0], file.name);
  else
    modal(
      "Select a worksheet",
      select(
        "Worksheet",
        "sheet",
        book.worksheets.map((s) => s.name),
      ),
      (f) => accept(type, book.getWorksheet(f.get("sheet")), file.name),
      "Import",
    );
}
function sample() {
  if (dirty && !confirm("Replace the unsaved plan with sample data?")) return;
  p = blank();
  p.demo = true;
  p.files = { rooms: "Sample Room Usage", sections: "Sample Section List" };
  p.rooms = Array.from({ length: 10 }, (_, i) => ({
    id: (i < 6 ? "K" : "L") + (i < 6 ? i + 1 : i - 5),
    cap: 18 + (i % 4) * 2,
    desks: 22,
    active: true,
  }));
  let names = [
    "A. Reed",
    "B. Stone",
    "C. Hart",
    "D. Winters",
    "E. Flores",
    "F. Silva",
    "G. Roe",
    "H. Hill",
    "I. Kim",
    "J. Oak",
  ];
  names.forEach((teacher, i) => {
    let course = [
      "Algebra",
      "Calculus",
      "History",
      "Literature",
      "Biology",
      "Chemistry",
      "Spanish",
      "Physics",
      "English",
      "Writing",
    ][i];
    p.prev.push({ teacher, course, room: R()[i].id, block: blocks[i % 7] });
    blocks.forEach((b, j) => {
      if ((i + j) % 4)
        p.sections.push({
          teacher,
          course,
          time: b + "1234",
          size: 12 + ((j + i) % 9),
          status: "Include",
          row: S().length + 2,
          code: "",
        });
    });
  });
  p.rules.push({
    label: "Math classrooms",
    by: "Teacher",
    mode: "Only",
    rooms: ["K1", "K2", "K3"],
    items: names.slice(0, 2),
    blocks: [],
  });
  generate(p);
  dirty = false;
  go("Schedule");
}
function run() {
  ensure(
    S().length && R().length,
    "Load the Section List and Room Usage files first.",
  );
  ensure(p.year.trim(), "Enter the school year.");
  let missing = p.rules.filter(
    (r) =>
      r.rooms.some((x) => !R().some((t) => t.id === x)) ||
      !S().some((s) => applies(r, s)),
  );
  if (
    missing.length &&
    !confirm(
      "These rules have missing rooms or no matches: " +
        missing.map((x) => x.label).join(", ") +
        ". Continue anyway?",
    )
  )
    return;
  if (
    diffs().length &&
    !confirm("Use the current section list despite unresolved PDF differences?")
  )
    return;
  if (
    p.generated &&
    !confirm("Recalculate unlocked assignments? Locked rooms will stay fixed.")
  )
    return;
  let next = structuredClone(p);
  generate(next);
  p = next;
  changed(false);
  go("Schedule");
}
function newTerm() {
  modal(
    "Start another semester",
    `<p>Save this plan first. The next semester starts with an empty section list. You can reuse the current rooms, rules and assignments as history.</p><div class="pair">${field("School year", "year", p.year, "text", "required")}${select("Semester", "sem", ["1", "2"], p.sem === "1" ? "2" : "1")}</div>` +
      check("rooms", "yes", !p.demo, "Reuse rooms and previous assignments") +
      check("rules", "yes", !p.demo, "Copy annual rules for review"),
    (f) => {
      if (dirty && !confirm("Discard unsaved changes and start another term?"))
        throw Error("Save the current plan first.");
      const n = blank();
      n.year = f.get("year");
      n.sem = f.get("sem");
      if (f.has("rooms")) {
        n.rooms = p.rooms;
        n.prev = p.generated
          ? S()
              .filter((s) => s.room)
              .map(({ room, course, teacher, time }) => ({
                room,
                course,
                teacher,
                block: time[0],
              }))
          : p.prev;
        n.files.rooms = "Previous term catalog";
      }
      if (f.has("rules")) n.rules = p.rules;
      p = n;
      dirty = true;
      tab = "Files";
    },
    "Start new term",
  );
}
function openPlan() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.onchange = async () => {
    try {
      const data = JSON.parse(await input.files[0].text());
      ensure(
        data.version === 1 &&
          ["rules", "sections", "rooms", "pdf", "prev", "ignored"].every((k) =>
            Array.isArray(data[k]),
          ) &&
          data.files,
        "Invalid plan",
      );
      for (let s of data.sections)
        ensure(
          (s.size === null || Number.isInteger(s.size)) &&
            typeof s.teacher === "string" &&
            typeof s.course === "string" &&
            typeof s.time === "string",
          "Invalid section",
        );
      for (let r of data.rooms)
        ensure(
          Number.isInteger(r.cap) &&
            (r.desks == null || Number.isInteger(r.desks)),
          "Invalid room",
        );
      if (dirty && !confirm("Replace unsaved changes with this plan?")) return;
      ensure(
        data.sections.every(
          (s) => !s.room || data.rooms.some((r) => r.id === s.room),
        ),
        "Unknown room in plan",
      );
      let old = p;
      try {
        p = data;
        go(p.generated ? "Schedule" : "Files");
        dirty = false;
      } catch (e) {
        p = old;
        go("Files");
        throw e;
      }
    } catch (e) {
      error(e);
    }
  };
  input.click();
}
document.addEventListener("click", async (e) => {
  let b = e.target.closest("[data-act]");
  if (!b) return;
  let id = b.dataset.id,
    i = Number(id);
  try {
    switch (b.dataset.act) {
      case "remove":
        if (confirm("Remove this section from this plan?")) {
          S().splice(i, 1);
          changed(false);
          dlg.close();
          render();
        }
        break;
      case "tab":
        go(id);
        break;
      case "close":
        dlg.close();
        break;
      case "demo":
        sample();
        break;
      case "new":
        newTerm();
        break;
      case "next":
        ensure(S().length && R().length, "Import both Excel files first.");
        go("Sections");
        break;
      case "pending":
        tab = "Sections";
        filter = "Needs review";
        query = "";
        render();
        break;
      case "generate":
        run();
        break;
      case "export":
        await exportPlan(p);
        break;
      case "save":
        save(
          new Blob([JSON.stringify(p)], { type: "application/json" }),
          "ATS-" + p.year + "-SEM" + p.sem + ".json",
        );
        dirty = false;
        toast("Plan downloaded. Keep this file private.");
        break;
      case "open":
        openPlan();
        break;
      case "rule":
        rule(i);
        break;
      case "deleteRule":
        if (confirm("Remove this rule?")) {
          p.rules.splice(i, 1);
          changed();
          render();
        }
        break;
      case "room":
        room(i);
        break;
      case "edit":
        edit(i);
        break;
      case "pdf":
        pdfReview();
        break;
      case "diffEdit": {
        let d = diffs()[i];
        edit(S().indexOf(d.s), d.t);
        break;
      }
      case "ignore":
        p.ignored.push(key(diffs()[i]));
        changed(false);
        render();
        pdfReview();
        break;
      case "clearPDF":
        p.pdf = [];
        delete p.files.pdf;
        p.ignored = [];
        changed(false);
        render();
        break;
      case "compare":
        modal(
          "Room changes",
          S()
            .filter((s) => s.room && s.old?.length && !s.old.includes(s.room))
            .map(
              (s) =>
                `<p><b>${esc(s.teacher + " · " + s.time)}</b><br>${esc(s.course + " · " + s.old.join(", ") + " → " + s.room)}</p>`,
            )
            .join("") || "<p>No changes among matched teachers.</p>",
        );
        break;
      case "help":
        modal(
          "Plan a semester",
          `<p>1. Import the Section List and a previous Room Usage worksheet. Add an optional PDF to review changes before generating.</p><p>2. Check Sections. Edit unfamiliar courses to Include them. Mark arts and PE as Separate. Confirm teacher names, enrollment and time before proceeding.</p><p>3. Check Rooms. Add annual rules for teachers, courses or blocks. Only and Exclude are mandatory.</p><p>4. Generate the schedule. The planner favors earlier rooms and fewer moves. Click a class to move or lock it. Editing a rule or room clears unlocked assignments.</p><p>5. Export Excel for review. Save plan downloads a private JSON file with your records. Use Open plan to resume, then New term to copy rooms and rules. Keep each semester’s file for your history.</p>`,
        );
        break;
    }
  } catch (e) {
    error(e);
  }
});
page.onchange = (e) => {
  let t = e.target;
  if (t.dataset.file)
    upload(t.files[0], t.dataset.file)
      .catch(error)
      .finally(() => (t.value = ""));
  if (t.id === "filter") {
    filter = t.value;
    render();
  }
  if (["year", "sem"].includes(t.name)) {
    p[t.name] = t.value;
    dirty = true;
  }
};
page.oninput = (e) => {
  if (e.target.matches(".search")) {
    query = e.target.value;
    $("#results").innerHTML = sections();
    icons();
  }
};
for (let ev of ["dragover", "dragleave", "drop"])
  page.addEventListener(ev, (e) => {
    e.preventDefault();
    let z = e.target.closest("[data-drop]");
    if (!z) return;
    z.classList.toggle("hover", ev === "dragover");
    if (ev === "drop")
      upload(e.dataTransfer.files[0], z.dataset.drop).catch(error);
  });
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
render();
