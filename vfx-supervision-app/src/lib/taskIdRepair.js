import { useEffect } from "react";
import { scopedKey } from "./projects.js";
import * as sharedStore from "./sharedStore.js";

// Every task id must be unique across a project's shots: Review & Dailies,
// the Shot Viewer and every "Review →" link find a task by its id, so two
// shots sharing one sent Revise / Final to the wrong shot and showed the
// other shot's versions (066_030, 2026-12-08). When a duplicate turns up,
// the copy on the later shot (in stored order, so every open copy of the
// app picks the same one) gets a fresh id. Nothing else on the task changes.

// Returns the same array if nothing needs fixing.
export function dedupeTaskIds(shots) {
  const seen = new Set();
  let changed = false;
  const next = shots.map((shot) => {
    let shotChanged = false;
    const tasks = (shot.tasks ?? []).map((task) => {
      if (task?.id == null || !seen.has(task.id)) {
        if (task?.id != null) seen.add(task.id);
        return task;
      }
      shotChanged = true;
      const id = crypto.randomUUID();
      seen.add(id);
      console.warn(`Task ${task.type} on ${shot.shotCode} shared id ${task.id} with another task — given a new id.`);
      return { ...task, id };
    });
    if (!shotChanged) return shot;
    changed = true;
    return { ...shot, tasks };
  });
  return changed ? next : shots;
}

// Runs for the open project whenever its shots change.
export function useTaskIdRepair(project, enabled) {
  useEffect(() => {
    if (!enabled || !project?.id) return;
    const key = scopedKey("vfx-supe-post-reports", project.id);
    let cancelled = false;
    const apply = () => {
      if (cancelled) return;
      const shots = sharedStore.read(key);
      const next = dedupeTaskIds(shots);
      if (next !== shots) sharedStore.write(key, next);
    };
    apply();
    // Deferred so the write doesn't happen inside the store's own notify.
    const unsubscribe = sharedStore.subscribe(key, () => setTimeout(apply, 0));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [project?.id, enabled]);
}
