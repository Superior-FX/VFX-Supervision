// Per-version notes. Each submission's entry in task.versionHistory carries
// the artist's note (`note`, written by Upload Shot) and, from 2026-10-05 on,
// the supervisor's note for that version (`supNote`). task.versionNote /
// task.supNote still mirror the current version, so older readers keep
// working; versions from before this have no supNote of their own.

export function versionNotes(task, version) {
  const history = task.versionHistory ?? [];
  const entry = history.find((v) => v.version === version);
  const isCurrent = version === (task.version ?? null);
  return {
    artistNote: entry?.note ?? (isCurrent ? task.versionNote : undefined),
    supNote: entry?.supNote ?? (isCurrent && mirrorBelongsTo(task, version) ? task.supNote : undefined),
    submittedAt: entry?.submittedAt ?? null,
  };
}

// Whether task.supNote (the task-level mirror) is this version's note.
// Saves record which version it was (supNoteVersion); for older records,
// a note that's the same as an earlier version's was carried over by a
// resubmission and isn't this version's.
function mirrorBelongsTo(task, version) {
  if (!task.supNote) return false;
  if (task.supNoteVersion != null) return task.supNoteVersion === version;
  return !(task.versionHistory ?? []).some((v) => v.version !== version && v.supNote === task.supNote);
}

// For a new submission: the version history with the outgoing version's
// supe note kept on that version (older records only had it on the task),
// so the new version starts with no supe notes of its own.
export function historyKeepingSupNote(task) {
  const history = task.versionHistory ?? [];
  const prev = task.version ?? null;
  const note = prev == null ? undefined : versionNotes(task, prev).supNote;
  if (prev == null || !note || history.find((v) => v.version === prev)?.supNote) return history;
  return history.some((v) => v.version === prev)
    ? history.map((v) => (v.version === prev ? { ...v, supNote: note } : v))
    : [...history, { version: prev, supNote: note }].sort((a, b) => a.version - b.version);
}

// Saves the supervisor's note on the task's current version (and the
// task-level mirror).
export function withCurrentSupNote(task, note) {
  const supNote = note.trim() || undefined;
  const history = task.versionHistory ?? [];
  const version = task.version ?? null;
  const nextHistory =
    version == null
      ? history
      : history.some((v) => v.version === version)
        ? history.map((v) => (v.version === version ? { ...v, supNote } : v))
        : [...history, { version, supNote }].sort((a, b) => a.version - b.version);
  return { ...task, supNote, supNoteVersion: version ?? undefined, versionHistory: nextHistory };
}
