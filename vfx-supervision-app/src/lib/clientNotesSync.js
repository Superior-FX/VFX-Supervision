import { useEffect } from "react";
import { statusSince, withStatus } from "../data/taskStatus.js";
import { scopedKey } from "./projects.js";
import { hasContent, loadProjectFeedback } from "./reviewFeedback.js";
import * as sharedStore from "./sharedStore.js";

// When the client leaves notes on a submitted version (through a review
// link), that task moves to Client Notes automatically, so the version they
// gave notes on can't be sent again or delivered by mistake.
//
// Rules:
// - Only notes on the task's current version count, and only ones that
//   aren't a plain Approved (changes requested, or a comment/drawing with
//   no decision).
// - Only tasks still waiting on a call move: Pending, Comp Approved,
//   Pending Client Review or Final. A task already being worked on
//   (WIP, Needs Revision, Client Notes) is left alone.
// - The notes have to be newer than when the task got its current status,
//   so a supervisor who deliberately moves a task on after reading the notes
//   isn't overridden, and old notes don't flip tasks the first time this runs.
//   Tasks with no recorded status history only move from Pending Client Review.

const FLIP_FROM = new Set(["pending", "comp_approved", "client_review", "final"]);
const POLL_MS = 60_000;

const isClientNote = (f) => hasContent(f) && f.decision !== "approved";
const noteTime = (f) => f.updated_at || f.created_at || "";

// Returns the same array if nothing changes.
export function applyClientNotes(shots, feedback) {
  const notes = feedback.filter(isClientNote);
  if (!notes.length || !shots.length) return shots;
  let changed = false;
  const next = shots.map((shot) => {
    let shotChanged = false;
    const tasks = shot.tasks.map((task) => {
      if (task.version == null || !FLIP_FROM.has(task.status)) return task;
      const latest = notes
        .filter(
          (f) => f.shot_code === shot.shotCode && f.task_type === task.type && Number(f.version) === Number(task.version)
        )
        .map(noteTime)
        .sort()
        .pop();
      if (latest === undefined) return task;
      const since = statusSince(task);
      if (since ? new Date(latest) <= new Date(since) : task.status !== "client_review") return task;
      shotChanged = true;
      return withStatus(task, "client_notes");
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
