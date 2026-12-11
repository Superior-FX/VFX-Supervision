// Task status lifecycle:
// assigned -> wip (artist clicks Start, or Resume after a revision request)
//   -> pending (artist clicks Submit in Upload Shot)
//   -> needs_revision (supervisor clicks Revise) -> back to wip via Resume
//   -> comp_approved (Comp Supervisor clicks Final) -> final (VFX Supervisor)
//   -> final (VFX Supervisor / Admin clicks Final, from pending or comp_approved)
//   -> client_review (VFX Supervisor / Admin clicks Client Review: approved
//      internally, now waiting on the client) -> final or needs_revision
//   final -> pending (anyone but an Artist clicks Unfinal on the task in
//      Post Reports; it goes back into Review & Dailies)
//   pending / comp_approved / client_review / final -> client_notes
//      (automatic: the client left notes, other than Approved, on the
//      submitted version — see lib/clientNotesSync.js) -> wip via Resume,
//      same as needs_revision. Keeps a version with client notes from being
//      sent or delivered again.
//   pending / comp_approved / client_review -> client_approved (automatic:
//      the client clicked Approved on the submitted version)
//   -> pending_di (VFX Supervisor clicks Pending DI Approval in Review &
//      Dailies, which asks whether to create the full-res version: Yes builds
//      submissions/<shot>/{full_res,proxy}/ in the project folder, No only
//      tracks the status). Undo Pending DI goes back to client_approved.
//   -> final (our internal Final: delivered to editorial, completely done)
export const TASK_STATUSES = {
  assigned: { label: "Assigned", tone: null },
  wip: { label: "WIP", tone: "warning" },
  pending: { label: "Pending", tone: "accent" },
  comp_approved: { label: "Comp Approved", tone: "info" },
  client_review: { label: "Pending Client Review", tone: "client" },
  client_approved: { label: "Client Approved", tone: "approved" },
  pending_di: { label: "Pending DI Approval", tone: "di" },
  needs_revision: { label: "Needs Revision", tone: "danger" },
  client_notes: { label: "Client Notes", tone: "notes" },
  final: { label: "Final", tone: "success" },
};

// Submitted and still waiting on a final call: nobody has looked yet, the
// Comp Supervisor approved it and it's waiting on the VFX Supervisor, or
// it's approved internally and waiting on the client. All three stay in
// Review & Dailies, where the Final / Revise call is made.
export function isInReview(status) {
  return (
    status === "pending" ||
    status === "comp_approved" ||
    status === "client_review" ||
    status === "client_approved" ||
    status === "pending_di"
  );
}

// Sent back for more work: by us (Needs Revision) or by the client's notes.
export function isRevision(status) {
  return status === "needs_revision" || status === "client_notes";
}

export function taskStatusInfo(status) {
  return TASK_STATUSES[status] ?? TASK_STATUSES.assigned;
}

// Every status change goes through here so it's timestamped in
// task.statusHistory ([{ status, at }], oldest first) — the Dashboard reads
// it for review/revision wait times and "finaled this week". Tasks from
// before this existed simply have no history. Setting the same status
// again (e.g. a resubmit while already pending) still logs, since it's a
// real event.
export function withStatus(task, status) {
  return {
    ...task,
    status,
    statusHistory: [...(task.statusHistory ?? []), { status, at: new Date().toISOString() }],
  };
}

// Merges a generic field patch into a task, routing a status change in it
// through withStatus — for editors (Post Reports, Review) whose patches
// usually touch other fields (notes, assignees) and only sometimes status.
export function applyTaskPatch(task, patch) {
  const { status, ...rest } = patch;
  const merged = { ...task, ...rest };
  return status !== undefined && status !== task.status ? withStatus(merged, status) : merged;
}

// When a task last entered its current status, or null if unrecorded.
export function statusSince(task) {
  const history = task.statusHistory ?? [];
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].status === task.status) return history[i].at;
  }
  return null;
}

// The single most "urgent"/active status across a list of tasks, in
// priority order — used wherever a group of tasks (a shot's, or one
// artist's on that shot) needs to collapse down to one status badge.
export function aggregateTaskStatus(tasks) {
  const statuses = tasks.map((t) => t.status || "assigned");
  if (statuses.includes("client_notes")) return taskStatusInfo("client_notes");
  if (statuses.includes("needs_revision")) return taskStatusInfo("needs_revision");
  if (statuses.includes("wip")) return taskStatusInfo("wip");
  if (statuses.includes("pending")) return taskStatusInfo("pending");
  if (statuses.includes("comp_approved")) return taskStatusInfo("comp_approved");
  if (statuses.includes("client_review")) return taskStatusInfo("client_review");
  if (statuses.includes("client_approved")) return taskStatusInfo("client_approved");
  if (statuses.includes("pending_di")) return taskStatusInfo("pending_di");
  if (statuses.length > 0 && statuses.every((s) => s === "final")) return taskStatusInfo("final");
  return taskStatusInfo("assigned");
}

// Which Shot Board column a task's real status places it in — the board
// is driven live by this, not a separately-tracked field, so a task always
// sits where its actual progress says it should. needs_revision sits with
// wip in "progress" (the artist needs to keep working on it either way);
// its box gets an extra highlight in Shot Board rather than its own column.
export function boardColumnForStatus(status) {
  if (status === "wip" || isRevision(status)) return "progress";
  if (isInReview(status)) return "review";
  if (status === "final") return "final";
  return "bidding";
}

// The board column a whole shot would show under, from its most urgent
// task (same priority order as aggregateTaskStatus) — Shot Board itself
// works per-task via boardColumnForStatus, but Dashboard's shot-level
// board-count pulse and "needs attention" list need one column per shot.
export function shotBoardColumn(tasks) {
  const statuses = tasks.map((t) => t.status || "assigned");
  if (statuses.length === 0) return "bidding";
  if (statuses.some(isRevision) || statuses.includes("wip")) return "progress";
  if (statuses.some(isInReview)) return "review";
  if (statuses.every((s) => s === "final")) return "final";
  return "bidding";
}
