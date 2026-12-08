import { padScene } from "./folderPath.js";
import { sortByDueComplexityName, sortByShotCode } from "./sortShots.js";
import { getAssignees, hasAssignee } from "./taskAssignees.js";

// Shared by Review & Dailies and the Shot Viewer: "Sort by" (how the list
// is ordered or narrowed), then "Show" (all shots, one shot, or one task
// type), then the list of things to look at — submissions (optionally every
// version), plates, and reference.

// How the list is ordered/narrowed. "shot", "due" and "submitted" keep
// everything; the other three narrow it to one artist/task/scene (still in
// shot-code order inside that).
export const SORT_MODES = [
  { id: "shot", label: "Shot" },
  { id: "due", label: "Due date" },
  { id: "artist", label: "Artist" },
  { id: "task", label: "Task" },
  { id: "scene", label: "Scene" },
  { id: "submitted", label: "Date submitted" },
];

export const SHOW_MODES = [
  { id: "all", label: "All shots" },
  { id: "shot", label: "One shot" },
  { id: "task", label: "One task" },
];

// The task-type choice under "One task" that lists every plate.
export const PLATE_CHOICE = "Plate";

export const sceneLabel = (shot) => `SC${padScene(shot.scene)}`;

// When a version was handed in, from its versionHistory entry.
export function submittedAt(task, version = task.version) {
  return (task.versionHistory ?? []).find((v) => v.version === version)?.submittedAt ?? null;
}

export function formatSubmitted(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// The choices for Sort by's second dropdown, from what's actually listed.
export function sortValueOptions(rows, mode) {
  const values = new Set();
  for (const { shot, task } of rows) {
    if (mode === "artist") getAssignees(task).forEach((a) => values.add(a));
    else if (mode === "task") values.add(task.type);
    else if (mode === "scene") values.add(sceneLabel(shot));
  }
  return [...values].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

// rows ([{ shot, task }], already in shot-code order) sorted or narrowed.
export function applySort(rows, mode, value, shots) {
  if (mode === "submitted") {
    // Newest submission first; anything without a recorded date goes last.
    return [...rows].sort((a, b) => (submittedAt(b.task) ?? "").localeCompare(submittedAt(a.task) ?? ""));
  }
  if (mode === "due") {
    const dueRank = new Map(sortByDueComplexityName(shots).map((shot, i) => [shot.id, i]));
    return [...rows].sort((a, b) => dueRank.get(a.shot.id) - dueRank.get(b.shot.id));
  }
  if (mode === "artist") return rows.filter(({ task }) => hasAssignee(task, value));
  if (mode === "task") return rows.filter(({ task }) => task.type === value);
  if (mode === "scene") return rows.filter(({ shot }) => sceneLabel(shot) === value);
  return rows;
}

// Every version of a task that was submitted, newest first.
export function submittedVersionsOf(task) {
  const set = new Set((task.versionHistory ?? []).map((v) => v.version));
  if (task.version != null && task.reviewFile) set.add(task.version);
  return [...set].filter((v) => v != null).sort((a, b) => b - a);
}

// The list to pick from. Each entry: { key, kind: "task" | "plate", shot,
// task, version, view } — view is what the player opens on (null = the
// task's latest version, an older version number, or "plate"). A plate
// entry still carries a task of its shot, since the pages address what's
// on screen by task.
//
//   allVersions   list every submitted version, not just the latest
//   plates        add each shot's plate (after its submissions)
export function buildEntries(rows, { allVersions = false, plates = false } = {}) {
  const entries = [];
  const plateDone = new Set();
  const addPlate = (shot, task) => {
    if (!plates || plateDone.has(shot.id) || !shot.plate?.proxy) return;
    plateDone.add(shot.id);
    entries.push({ key: `plate:${shot.id}`, kind: "plate", shot, task, version: null, view: "plate" });
  };
  rows.forEach(({ shot, task }, i) => {
    const versions = allVersions ? submittedVersionsOf(task) : task.version != null ? [task.version] : [];
    for (const v of versions) {
      const latest = v === task.version;
      entries.push({ key: `${task.id}:${v}`, kind: "task", shot, task, version: v, view: latest ? null : v });
    }
    // The plate goes after the last of this shot's rows.
    if (rows[i + 1]?.shot.id !== shot.id) addPlate(shot, task);
  });
  return entries;
}

// Show: the choices for "One shot" / "One task", from the entries.
export function showValueOptions(entries, show) {
  if (show === "shot") {
    const seen = new Map();
    for (const e of entries) if (!seen.has(e.shot.id)) seen.set(e.shot.id, e.shot);
    return sortByShotCode([...seen.values()]).map((s) => ({ value: s.id, label: s.shotCode }));
  }
  if (show === "task") {
    const types = new Set(entries.filter((e) => e.kind === "task").map((e) => e.task.type));
    const list = [...types].sort((a, b) => a.localeCompare(b)).map((t) => ({ value: t, label: t }));
    if (entries.some((e) => e.kind === "plate")) list.push({ value: PLATE_CHOICE, label: "Plates" });
    return list;
  }
  return [];
}

export function applyShow(entries, show, value) {
  if (show === "shot") return entries.filter((e) => e.shot.id === value);
  if (show === "task") {
    if (value === PLATE_CHOICE) return entries.filter((e) => e.kind === "plate");
    return entries.filter((e) => e.kind === "task" && e.task.type === value);
  }
  return entries;
}

// The key of the entry for what's on screen.
export function entryKeyFor(task, shot, view) {
  if (!task) return "";
  if (view === "plate") return `plate:${shot.id}`;
  return `${task.id}:${view ?? task.version}`;
}

// URL params for opening an entry (?task=…&shot=…&version=N|plate). The
// shot is carried too, so a task id that ever turns up on two shots still
// opens the right one.
export function entryParams(entry) {
  const params = { task: entry.task.id, shot: entry.shot.id };
  return entry.view == null ? params : { ...params, version: String(entry.view) };
}

// The { shot, task } a ?task= (and ?shot=) link points at: the task on that
// shot when the link names one, else the first shot with that task id.
export function findTaskIn(shots, taskId, shotId) {
  if (!taskId) return null;
  if (shotId) {
    const shot = shots.find((s) => s.id === shotId);
    const task = shot?.tasks.find((t) => t.id === taskId);
    if (task) return { shot, task };
  }
  for (const shot of shots) {
    const task = shot.tasks.find((t) => t.id === taskId);
    if (task) return { shot, task };
  }
  return null;
}

// "/review?task=…&shot=…" — the link other pages use to open a task.
export const taskLink = (path, shot, task) => `${path}?task=${task.id}&shot=${shot.id}`;

// Parses ?version= into a view for this task: null (latest), a number, or "plate".
export function viewFromParam(param, task) {
  if (!param || !task) return null;
  if (param === "plate") return "plate";
  const n = Number(param);
  return Number.isInteger(n) && n > 0 && n !== Number(task.version) ? n : null;
}
