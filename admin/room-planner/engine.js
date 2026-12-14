export const blocks = [..."ABCDEFG"];
export const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const aliases = [
  "world hist|worldhis|world h",
  "ap human geo|aphumang",
  "ap physics|ap phys",
  "litra|litrtra",
  "exp oral|exporal",
  "ap rese|ap rease",
  "trig",
  "o voc|orientvoc",
  "wri sty|wrt sty",
  "spanish|span 9",
  "adv eng lit|advenlit",
  "lec y red|lecred",
  "calc|calculus",
  "env projects|envproject",
  "ap calc|apcalcab",
  "business|bus admin",
  "everydaymed|everydmed",
  "ap lang|aplang",
  "college couns|coll couns",
  "ap precalc|apprecal",
  "macro|macroecono",
  "micro|microeco",
  "ap sem|ap semin",
  "speeches|s speeches",
  "bio|biolo",
  "hist de mex|essoecm",
  "civismo|researchm",
];
function stem(v) {
  return norm(v)
    .replace(/(?:iv|iii|ii|i| [12])$/, "")
    .replaceAll(" ", "");
}
export function subject(name) {
  let s = stem(name);
  return (
    aliases.find((row) =>
      row.split("|").some((v) => norm(v).replaceAll(" ", "") === s),
    ) || s
  );
}
export function matches(label, name) {
  let [last, first = ""] = label.split(",").map(norm);
  let n = norm(name);
  if (label.includes(","))
    return (
      !!last &&
      (" " + n + " ").includes(" " + last + " ") &&
      (!first ||
        n
          .split(" " + last)[0]
          .split(" ")
          .slice(0, 2)
          .some((word) => word[0] === first[0]))
    );
  return n === norm(label) || (" " + n + " ").includes(" " + norm(label) + " ");
}
export function warning(s, rooms) {
  if (s.room && s.size > limit(rooms.find((r) => r.id === s.room)))
    return "Confirm capacity";
  return s.note || (!s.size ? "Check enrollment" : "");
}
export function history(s, prev) {
  const freq = new Map();
  for (let p of prev)
    if (
      matches(p.teacher, s.teacher) &&
      (p.teacher.includes(",") ||
        norm(s.teacher) === norm(p.teacher) ||
        subject(p.course) === subject(s.course))
    )
      freq.set(p.room, (freq.get(p.room) || 0) + 1);
  return [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a));
}
export function classify(s, prev) {
  if (
    /^(art |ap2dart|drama|dr\/pnt|musinst|band|vocmus|apmusic|perc|pe )/i.test(
      s.course,
    )
  )
    return "Separate";
  return prev.some((p) => subject(s.course) === subject(p.course))
    ? "Include"
    : "Review";
}
export function overlap(a, b) {
  return (
    a[0] === b[0] &&
    (!a.slice(1) ||
      !b.slice(1) ||
      [...a.slice(1)].some((d) => b.slice(1).includes(d)))
  );
}
export const limit = (r) => Math.min(r.cap, r.desks ?? r.cap);
export const applies = (rule, s) =>
  (!rule.blocks.length || rule.blocks.includes(s.time[0])) &&
  (rule.by === "All" ||
    rule.items.includes(rule.by === "Teacher" ? s.teacher : s.course));
export function issue(p, s, r) {
  if (!r || !r.active) return "Room unavailable";
  if (!s.teacher || !s.course || !/^[A-G][1-4]*$/.test(s.time))
    return "Check teacher, course or meeting time";
  if (!Number.isInteger(s.size) || s.size < 0) return "Enrollment unknown";
  if (
    !limit(r) ||
    (s.size > limit(r) &&
      !(
        s.lock &&
        s.room === r.id &&
        s.exception === r.id + ":" + s.size + ":" + limit(r)
      ))
  )
    return "Insufficient seats";
  for (let rule of p.rules)
    if (
      applies(rule, s) &&
      ((rule.mode === "Only" && !rule.rooms.includes(r.id)) ||
        (rule.mode === "Exclude" && rule.rooms.includes(r.id)))
    )
      return rule.label;
  return "";
}
export function conflict(p, s, id) {
  let reason = issue(
    p,
    s,
    p.rooms.find((r) => r.id === id),
  );
  if (reason) return reason;
  let x = p.sections.find(
    (t) =>
      t !== s &&
      t.room &&
      overlap(s.time, t.time) &&
      (t.room === id || norm(t.teacher) === norm(s.teacher)),
  );
  return x
    ? (x.room === id ? "Room" : "Teacher") +
        " conflict with " +
        x.course +
        " " +
        x.time
    : "";
}
// Rectangular minimum cost assignment, with a private unassigned option per group.
function hungarian(cost) {
  const n = cost.length,
    m = cost[0].length,
    u = Array(n + 1).fill(0),
    v = Array(m + 1).fill(0),
    p = Array(m + 1).fill(0),
    way = [];
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0,
      min = Array(m + 1).fill(Infinity),
      used = [];
    do {
      used[j0] = true;
      let i0 = p[j0],
        d = Infinity,
        j1;
      for (let j = 1; j <= m; j++)
        if (!used[j]) {
          let cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < min[j]) {
            min[j] = cur;
            way[j] = j0;
          }
          if (min[j] < d) {
            d = min[j];
            j1 = j;
          }
        }
      for (let j = 0; j <= m; j++)
        if (used[j]) {
          u[p[j]] += d;
          v[j] -= d;
        } else min[j] -= d;
      j0 = j1;
    } while (p[j0]);
    do {
      let j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  let out = [];
  for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1;
  return out;
}
export function generate(p) {
  let ss = p.sections;
  for (let s of ss) {
    s.old = history(s, p.prev);
    s.reason = "";
    if (!s.lock) s.room = "";
  }
  for (let s of ss.filter((s) => s.lock)) {
    let why = conflict(p, s, s.room);
    if (why || s.status !== "Include")
      throw Error(
        "Unlock or edit " + s.course + " " + s.time + " in Sections. " + why,
      );
  }
  let pending = ss.filter((s) => s.status === "Include" && !s.lock);
  for (let s of pending) {
    if (
      ss.some(
        (t) =>
          t !== s &&
          t.status === "Include" &&
          norm(t.teacher) === norm(s.teacher) &&
          overlap(t.time, s.time),
      )
    )
      s.reason = "Teacher has overlapping classes";
    else if (!s.time || !blocks.includes(s.time[0]))
      s.reason = "Check meeting time";
    else if (!s.teacher || !s.course) s.reason = "Incomplete section";
    else if (s.size == null) s.reason = "Enrollment unknown";
  }
  // Match full blocks together. Disjoint day patterns may reuse rooms.
  let groups = [
    ...new Set(
      pending
        .filter((s) => !s.reason)
        .map(
          (s) =>
            s.time[0] +
            (s.time.length === 1
              ? "1234"
              : s.time.slice(1).split("").sort().join("")),
        ),
    ),
  ].sort((a, b) => b.length - a.length || a.localeCompare(b));
  for (let pass = 0; pass < 3; pass++)
    for (let time of groups) {
      let list = pending.filter(
        (s) =>
          !s.reason &&
          s.time[0] === time[0] &&
          (s.time.length === 1
            ? "1234"
            : s.time.slice(1).split("").sort().join("")) === time.slice(1),
      );
      if (!list.length) continue;
      list.forEach((s) => (s.room = ""));
      let rooms = p.rooms.filter(
        (r) =>
          r.active && !ss.some((t) => t.room === r.id && overlap(time, t.time)),
      );
      let matrix = list.map((s) => {
        let fav = p.rules.filter((a) => a.mode === "Prefer" && applies(a, s));
        let other = ss.filter((t) => t.room && t.teacher === s.teacher);
        return rooms
          .map((r) =>
            issue(p, s, r)
              ? 1e10
              : fav.filter((a) => !a.rooms.includes(r.id)).length * 5000 +
                (s.old.length && !s.old.includes(r.id) ? 1000 : 0) +
                (other.length && !other.some((t) => t.room === r.id)
                  ? 100
                  : 0) +
                Math.max(0, s.old.indexOf(r.id)) * 10 +
                Math.min(9, (limit(r) - s.size) / 10),
          )
          .concat(list.map(() => 1e8));
      });
      hungarian(matrix).forEach((x, i) => {
        list[i].room = rooms[x]?.id || "";
      });
    }
  for (let s of pending.filter((s) => !s.room && !s.reason)) {
    let possible = p.rooms.filter((r) => !issue(p, s, r));
    let fits = p.rooms.filter(
      (r) => r.active && limit(r) >= s.size && limit(r) > 0,
    );
    s.reason = !fits.length
      ? "No room with enough seats"
      : !possible.length
        ? "Check required rules or meeting time"
        : "Eligible rooms busy: " + possible.map((r) => r.id).join(", ");
  }
  p.generated = true;
}
