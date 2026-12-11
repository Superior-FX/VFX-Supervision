import { aggregateTaskStatus } from "../data/taskStatus.js";
import { DECISIONS, approvedWithNotes, formatFeedbackDate, unnotedMarks } from "./reviewFeedback.js";
import { formatVersion } from "./fsAccess.js";
import { versionLabel } from "./versionLabel.js";
import { versionNotes } from "./versionNotes.js";

// Per-shot rollups for the Post Reports spreadsheet and its .xlsx export:
// each task's latest submitted version, the client's notes, and our own
// (supe) notes on it. Client notes stay up until the client leaves notes on
// a newer version; anything older is kept for looking back (olderClientNotes).

// [{ task, version: "i014_v003", submittedAt }] for every task that has been
// submitted. submittedAt is null for versions from before Upload Shot
// recorded it.
export function submittedVersions(shot) {
  return shot.tasks
    .filter((t) => t.version != null)
    .map((task) => ({
      task,
      version: versionLabel(task, task.version),
      submittedAt: versionNotes(task, task.version).submittedAt,
    }));
}

// The most urgent status among the submitted tasks — what the Submitted
// version cell is tinted by (same priority order as the shot's badge).
export function submittedStatus(shot) {
  const tasks = shot.tasks.filter((t) => t.version != null);
  return tasks.length ? aggregateTaskStatus(tasks) : null;
}

// Light cell fills for the .xlsx export, one per status tone — the same
// hues as the app's status pills, lightened so text stays readable.
export const STATUS_FILLS = {
  accent: { hex: "E0E7FF", label: "Pending (waiting on a supervisor)" },
  info: { hex: "F3E8FF", label: "Comp Approved" },
  client: { hex: "CFFAFE", label: "Pending Client Review" },
  warning: { hex: "FEF3C7", label: "WIP" },
  danger: { hex: "FDE2E1", label: "Needs Revision" },
  notes: { hex: "FFEDD5", label: "Client Notes" },
  approved: { hex: "DCFCE7", label: "Client Approved" },
  di: { hex: "DBEAFE", label: "Pending DI Approval" },
  success: { hex: "D1FAE5", label: "Final" },
};

// One note row for the spreadsheet.
const noteRow = (task, versionNum, f) => ({
  task,
  versionNum,
  version: formatVersion(versionNum),
  // True when it's on an earlier version than the one currently submitted.
  previous: versionNum !== Number(task.version),
  reviewer: f.reviewer_name || "Client",
  // When the client last saved these notes.
  at: f.updated_at || f.created_at || null,
  when: formatFeedbackDate(f.updated_at || f.created_at),
  // An Approved that came with notes shows as both Approved and Changes
  // requested, and is flagged (mixed) so we can check with the client.
  mixed: approvedWithNotes(f),
  decisions: approvedWithNotes(f)
    ? [DECISIONS.approved, DECISIONS.changes]
    : [DECISIONS[f.decision]].filter(Boolean),
  comment: f.comment?.trim() ?? "",
  drawings: f.annotations?.length ?? 0,
  // Frame numbers (1-based, as the player shows them) drawn on with no note.
  unnotedFrames: unnotedMarks(f).map((a) => a.frame + 1),
  approved: f.decision === "approved",
});

// A task's client feedback grouped by version, newest version first:
// [{ versionNum, rows: [feedback] }]. Ignores versions above the submitted one.
function feedbackByVersion(shot, task, feedback) {
  const groups = new Map();
  for (const f of feedback) {
    if (f.shot_code !== shot.shotCode || f.task_type !== task.type) continue;
    const v = Number(f.version);
    if (!Number.isFinite(v) || v > Number(task.version)) continue;
    if (!groups.has(v)) groups.set(v, []);
    groups.get(v).push(f);
  }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([versionNum, rows]) => ({ versionNum, rows }));
}

// The client's notes that are still current: per task, the newest version
// the client left notes on. A new submission doesn't clear them — they stay
// until the client leaves notes on the new version.
// [{ task, versionNum, version, previous, reviewer, mixed, decisions, comment, drawings }]
export function clientNotes(shot, feedback) {
  if (!feedback?.length) return [];
  const out = [];
  for (const task of shot.tasks) {
    if (task.version == null) continue;
    const [latest] = feedbackByVersion(shot, task, feedback);
    if (latest) for (const f of latest.rows) out.push(noteRow(task, latest.versionNum, f));
  }
  return out;
}

// Everything the client said on earlier revisions (older than what
// clientNotes shows), per task, newest version first.
export function olderClientNotes(shot, feedback) {
  if (!feedback?.length) return [];
  const out = [];
  for (const task of shot.tasks) {
    if (task.version == null) continue;
    for (const { versionNum, rows } of feedbackByVersion(shot, task, feedback).slice(1)) {
      for (const f of rows) out.push(noteRow(task, versionNum, f));
    }
  }
  return out;
}

// A task's supe note on its current version ("" if none).
export const taskSupNote = (task) =>
  (versionNotes(task, task.version ?? null).supNote ?? task.supNote ?? "").trim();

// The supervisor's note on each task's latest version.
// [{ task, version, note }]
export function internalNotes(shot) {
  return shot.tasks
    .map((task) => ({
      task,
      version: task.version != null ? formatVersion(task.version) : "",
      note: taskSupNote(task),
    }))
    .filter((n) => n.note);
}

// "11/30/2026" — the numeric date shown under a submitted version's time.
export const formatNumericDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });

// Plain-text versions for the spreadsheet export.
export const submittedVersionsText = (shot) =>
  submittedVersions(shot)
    .map(
      (v) =>
        `${v.task.type}: ${v.version}${
          v.submittedAt ? ` (${formatFeedbackDate(v.submittedAt)} — ${formatNumericDate(v.submittedAt)})` : ""
        }`
    )
    .join("; ");

// "Drawing with no note on frame 0012" (+ "assumed a mistake" on an Approved).
export function unnotedText(n) {
  if (!n.unnotedFrames?.length) return "";
  const frames = n.unnotedFrames.map((f) => String(f).padStart(4, "0")).join(", ");
  const what = n.unnotedFrames.length === 1 ? "Drawing with no note on frame" : "Drawings with no note on frames";
  return `${what} ${frames}${n.approved ? " — assumed a mistake, approval stands" : ""}`;
}

export const clientNotesText = (shot, feedback) =>
  clientNotes(shot, feedback)
    .map((n) =>
      [
        `${n.task.type} ${n.version}, ${n.reviewer}${n.when ? ` (${n.when})` : ""}:`,
        n.decisions.map((d) => d.label).join(" + "),
        n.mixed ? "(approved with notes, check with the client)" : "",
        n.comment,
        n.drawings ? `(${n.drawings} drawing${n.drawings === 1 ? "" : "s"})` : "",
        unnotedText(n),
      ]
        .filter(Boolean)
        .join(" ")
    )
    .join("\n");

export const internalNotesText = (shot) =>
  internalNotes(shot)
    .map((n) => `${n.task.type}${n.version ? ` ${n.version}` : ""}: ${n.note}`)
    .join("\n");
