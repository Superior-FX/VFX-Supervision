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
// Rules:
// - Only notes on the task's current version count, and only ones that
//   aren't a plain Approved: changes requested, a comment/drawing with no
//   decision, or an Approved that came with a comment/drawing.
// - Notes move a task that's still waiting on a call: Pending, Comp
//   Approved, Pending Client Review, Client Approved, Pending DI Approval or
//   Final. A task already being worked on (WIP, Needs Revision, Client
//   Notes) is left alone.
// - Approved only moves Pending, Comp Approved or Pending Client Review, and
//   only if there are no newer notes on that version.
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

// Returns the same array if nothing changes.
export function applyClientNotes(shots, feedback) {
  const notes = feedback.filter(isClientNote);
  const approvals = feedback.filter(isApproval);
  if ((!notes.length && !approvals.length) || !shots.length) return shots;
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
    const tasks = shot.tasks.map((task) => {
      if (task.version == null) return task;
      const latestNote = onVersion(notes, shot, task).map(noteTime).sort().pop();
      if (FLIP_FROM.has(task.status) && latestNote !== undefined && isNewer(latestNote, task)) {
        shotChanged = true;
        return withStatus(task, "client_notes");
      }
      const latestApproval = onVersion(approvals, shot, task).map(noteTime).sort().pop();
      if (
        APPROVE_FROM.has(task.status) &&
        latestApproval !== undefined &&
        isNewer(latestApproval, task) &&
        !(latestNote !== undefined && isNewer(latestNote, task))
      ) {
        shotChanged = true;
        return withStatus(task, "client_approved");
      }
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

    const apply = () => {
      if (cancelled || !feedback.length) return;
      const shots = sharedStore.read(key);
      const next = applyClientNotes(shots, feedback);
      if (next !== shots) sharedStore.write(key, next);
    };
    const refresh = async () => {
      try {
        feedback = await loadProjectFeedback(project.id);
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
