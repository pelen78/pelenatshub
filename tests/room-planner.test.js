import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  generate,
  conflict,
  classify,
  overlap,
  history,
} from "../admin/room-planner/engine.js";
import { parse, compare } from "../admin/room-planner/files.js";
const section = (teacher = "Alex Green", time = "A1234", size = 9) => ({
  teacher,
  time,
  size,
  course: "Alg II",
  status: "Include",
});
const plan = (...sections) => ({
  sections,
  rooms: [
    { id: "K1", active: true, cap: 18, desks: 14 },
    { id: "L2", active: true, cap: 22, desks: 22 },
  ],
  rules: [],
  prev: [{ teacher: "Green, A.", room: "L2", course: "Alg I" }],
});
test("Class capacity overrides continuity and reassigns scarce rooms", () => {
  const a = section(),
    b = section("B", undefined, 16),
    p = plan(a, b);
  generate(p);
  assert.equal(a.room, "K1");
  assert.equal(b.room, "L2");
});
test("Preferred rooms cannot override a mandatory restriction or a lock", () => {
  const a = section(),
    b = section("Bob"),
    p = plan(a, b);
  p.rules = [
    {
      by: "Teacher",
      items: ["Alex Green"],
      blocks: ["A"],
      rooms: ["L2"],
      mode: "Exclude",
      label: "Reserved",
    },
    {
      by: "Teacher",
      items: ["Alex Green"],
      blocks: [],
      rooms: ["L2"],
      mode: "Prefer",
    },
  ];
  generate(p);
  assert.equal(a.room, "K1");
  b.lock = true;
  p.rules = [];
  generate(p);
  assert.equal(b.room, "L2");
  p.rooms[1].active = false;
  assert.throws(() => generate(p), /Unlock/);
});
test("Meeting days, teacher conflicts and unconfirmed courses", () => {
  let p = plan(
    section("A", "A13"),
    section("A", "A24"),
    section("B", "A1234"),
    section("B"),
  );
  p.sections[3].status = "Review";
  generate(p);
  assert.ok(
    p.sections.slice(0, 3).every((s) => s.room && !conflict(p, s, s.room)),
  );
  assert.equal(overlap("A24", "A13"), false);
  assert.ok(overlap("A1234", "A13"));
  p.sections[3].status = "Include";
  generate(p);
  assert.equal(p.sections[2].room, "");
});
test("Capacity review is explicit and specific to a locked class", () => {
  let a = { ...section("A", "A1234", 23), room: "L2", lock: true },
    p = plan(a);
  assert.throws(() => generate(p));
  a.exception = "L2:23:22";
  generate(p);
  a.size = 24;
  assert.throws(() => generate(p));
});
test("Import room cells, faculty initials and course equivalents", () => {
  let s = new ExcelJS.Workbook().addWorksheet("Rooms");
  s.addRow(["Room (Seats)", "Desks", ..."ABCDEFG"]);
  s.addRow(["K3 (21)", "15 g 4 ch", "Green, A. (12)    -    Alg I"]);
  let { rooms, prev } = parse(s, "rooms");
  assert.equal(rooms[0].desks, 19);
  assert.deepEqual(history(section(), prev), ["K3"]);
  assert.equal(classify(section(), prev), "Include");
  assert.equal(classify({ ...section(), course: "Band II" }, prev), "Separate");
  assert.equal(
    compare(
      [section()],
      [{ teacher: "Green", time: "A1234", course: "Alg II" }],
    ).length,
    0,
  );
});
