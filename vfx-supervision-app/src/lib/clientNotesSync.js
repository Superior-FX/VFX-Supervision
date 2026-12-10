import { useEffect } from "react";
import { statusSince, withStatus } from "../data/taskStatus.js";
import { scopedKey } from "./projects.js";
import { approvedWithNotes, hasContent, loadProjectFeedback } from "./reviewFeedback.js";
import * as sharedStore from "./sharedStore.js";

// When the client leaves notes on a submitted version (through a review
// link), that task moves to Client Notes automatically, so the version they
// gave notes on can't be sent again or delivered by mistake. When they click
// Approved (and nobody left notes), it moves to Client Approved.
//
// It also copies each task's client feedback onto the task itself
// (task.clientFeedback = { [version]: [row] }), so the Shot Viewer can show
// it to artists: only supervisor roles can read review_feedback directly.
//
// Rules:
// - Only notes on the task's current version count, and only ones that
//   aren't a plain Approved: changes requested, a comment/drawing with no
//   decision, or an Approved that came with a comment/drawing.
// - Notes move a task that's still waiting on a call: Pending, Comp
//   Approved, Pending Client Review, Client Approved, Pending DI Approval or
//   Final. A task already being worked on (WIP, Needs Revision, Client
//   Notes) is left alone.
// - Approved only moves Pending, Comp Approved or Pending Client Review, and
//   only if there are no newer notes on that version. It also moves Client
//   Notes back to Client Approved when nothing on the version counts as
//   notes any more (the rules for what counts changed after the fact).
// - The notes have to be newer than when the task got its current status,
//   so a supervisor who deliberately moves a task on after reading the notes
//   isn't overridden, and old notes don't flip tasks the first time this runs.
//   Tasks with no recorded status history only move from Pending Client Review.

const FLIP_FROM = new Set(["pending", "comp_approved", "client_review", "client_approved", "pending_di", "final"]);
const APPROVE_FROM = new Set(["pending", "comp_approved", "client_review"]);
const POLL_MS = 60_000;

const isClientNote = (f) => hasContent(f) && (f.decision !== "approved" || approvedWithNotes(f));
const isApproval = (f) => f.decision === "approved" && !approvedWithNotes(f);
const noteTime = (f) => f.updated_at || f.created_at || "";

// The copy kept on a task: its client feedback grouped by version, oldest
// reviewer first; undefined when there's none.
const mirrorRow = (f) => ({
  id: f.id,
  shot_code: f.shot_code,
  task_type: f.task_type,
  version: Number(f.version),
  reviewer_name: f.reviewer_name || "Client",
  decision: f.decision ?? null,
  comment: f.comment ?? "",
  annotations: f.annotations ?? [],
  updated_at: f.updated_at || f.created_at || null,
});

function mirrorFor(shot, task, rows) {
  const byVersion = {};
  for (const f of rows) {
    if (f.shot_code !== shot.shotCode || f.task_type !== task.type) continue;
    const v = Number(f.version);
    if (!Number.isFinite(v)) continue;
    (byVersion[v] ??= []).push(mirrorRow(f));
  }
  for (const list of Object.values(byVersion)) list.sort((a, b) => (a.updated_at ?? "").localeCompare(b.updated_at ?? ""));
  return Object.keys(byVersion).length ? byVersion : undefined;
}

const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Returns the same array if nothing changes.
export function applyClientNotes(shots, feedback) {
  if (!shots.length) return shots;
  const content = feedback.filter(hasContent);
  const notes = content.filter(isClientNote);
  const approvals = content.filter(isApproval);
  const onVersion = (list, shot, task) =>
    list.filter(
      (f) => f.shot_code === shot.shotCode && f.task_type === task.type && Number(f.version) === Number(task.version)
    );
  // Newer than the task's current status (tasks without history: only from
  // Pending Client Review).
  const isNewer = (time, task) => {
    const since = statusSince(task);
    return since ? new Date(time) > new Date(since) : task.status === "client_review";
  };
  let changed = false;
  const next = shots.map((shot) => {
    let shotChanged = false;
    const tasks = shot.tasks.map((original) => {
      let task = original;
      if (task.version != null) {
        const latestNote = onVersion(notes, shot, task).map(noteTime).sort().pop();
        const latestApproval = onVersion(approvals, shot, task).map(noteTime).sort().pop();
        if (FLIP_FROM.has(task.status) && latestNote !== undefined && isNewer(latestNote, task)) {
          task = withStatus(task, "client_notes");
        } else if (
          APPROVE_FROM.has(task.status) &&
          latestApproval !== undefined &&
          isNewer(latestApproval, task) &&
          !(latestNote !== undefined && isNewer(latestNote, task))
        ) {
          task = withStatus(task, "client_approved");
        } else if (task.status === "client_notes" && latestNote === undefined && latestApproval !== undefined) {
          // Client Notes is only ever set here, by the client's feedback. If
          // nothing on this version counts as notes any more and the client
          // approved it (e.g. an Approved with a drawing but no note, which
          // older rules treated as notes), it goes back to Client Approved.
          task = withStatus(task, "client_approved");
        }
      }
      const mirror = mirrorFor(shot, task, content);
      if (!sameJson(task.clientFeedback, mirror)) {
        const { clientFeedback: _old, ...rest } = task;
        task = mirror ? { ...rest, clientFeedback: mirror } : rest;
      }
      if (task !== original) shotChanged = true;
      return task;
    });
    if (!shotChanged) return shot;
    changed = true;
    return { ...shot, tasks };
  });
  return changed ? next : shots;
}

// Runs for the open project: fetches the client's feedback now, every
// minute and whenever the window regains focus, and re-checks whenever the
// shots change (e.g. once the shared data has loaded).
export function useClientNotesSync(project, enabled) {
  useEffect(() => {
    if (!enabled || !project?.id) return;
    const key = scopedKey("vfx-supe-post-reports", project.id);
    let cancelled = false;
    let feedback = [];
    let loaded = false;

    const apply = () => {
      if (cancelled || !loaded) return;
      const shots = sharedStore.read(key);
      const next = applyClientNotes(shots, feedback);
      if (next !== shots) sharedStore.write(key, next);
    };
    // Only tabs someone is looking at ask the server, and a burst of focus
    // events (clicking back into the window) fetches once, not each time.
    let lastFetch = 0;
    const refresh = async () => {
      if (document.hidden) return;
      if (Date.now() - lastFetch < 15_000) return;
      lastFetch = Date.now();
      try {
        feedback = await loadProjectFeedback(project.id);
        loaded = true;
        apply();
      } catch {
        // Feedback table missing or unreadable: nothing to flag.
      }
    };

    refresh();
    const timer = setInterval(refresh, POLL_MS);
    window.addEventListener("focus", refresh);
    // Deferred so the write doesn't happen inside the store's own notify.
    const unsubscribe = sharedStore.subscribe(key, () => setTimeout(apply, 0));
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      unsubscribe();
    };
  }, [project?.id, enabled]);
}
