import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnnotatedPlayer from "../components/AnnotatedPlayer.jsx";
import BrowseControls from "../components/BrowseControls.jsx";
import ClientFeedbackEntry from "../components/ClientFeedback.jsx";
import FolderStatusBanner from "../components/FolderStatusBanner.jsx";
import ViewSelect from "../components/ViewSelect.jsx";
import { sourceRenderName, versionLabel } from "../lib/versionLabel.js";
import { isRevision, taskStatusInfo } from "../data/taskStatus.js";
import { useCurrentArtist } from "../lib/currentArtist.js";
import { useRole } from "../lib/role.js";
import { formatVersion } from "../lib/fsAccess.js";
import { scopedKey, useActiveProject } from "../lib/projects.js";
import {
  applyShow,
  applySort,
  buildEntries,
  entryKeyFor,
  entryParams,
  findTaskIn,
  formatSubmitted,
  showValueOptions,
  sortValueOptions,
  submittedAt,
  viewFromParam,
} from "../lib/reviewBrowse.js";
import { sortByShotCode } from "../lib/sortShots.js";
import { hasAssignee } from "../lib/taskAssignees.js";
import { useLocalStorageState } from "../lib/useLocalStorageState.js";
import { useProjectFolder } from "../lib/useProjectFolder.js";
import { isSubmittedVersion, usePlateProxy, useReviewProxy, versionChoices } from "../lib/useReviewProxy.js";
import { versionNotes } from "../lib/versionNotes.js";
import "./Review.css";
import "./ArtistReview.css";

// Shot Viewer — the artist's side of Review & Dailies: the same player,
// read-only, showing what the supervisor left on a submission (supe notes +
// per-frame annotations and their notes).
//
// It remembers the last shot viewed and the frame it was left on, so
// clicking away to another page and back via the sidebar returns the artist
// to exactly where they were. VIEW in Artist Report opens a specific task.
// Sort by + Show (shared with Review & Dailies) browse every task, version
// and plate on the shots the artist is on.
export default function ArtistReview() {
  const project = useActiveProject();
  const [searchParams, setSearchParams] = useSearchParams();
  const [postReports] = useLocalStorageState(scopedKey("vfx-supe-post-reports", project?.id), []);
  const [artists] = useLocalStorageState("vfx-supe-artists", []);
  const [lastTaskId, setLastTaskId] = useLocalStorageState(scopedKey("vfx-supe-viewer-last-task", project?.id), null);
  // { [taskId]: frame } — where each submission was last left.
  const [lastFrames, setLastFrames] = useLocalStorageState(scopedKey("vfx-supe-viewer-frames", project?.id), {});
  const folder = useProjectFolder(project);
  const currentArtist = useCurrentArtist(artists);

  const [sortMode, setSortMode] = useLocalStorageState(scopedKey("vfx-supe-viewer-sort", project?.id), "shot");
  const [sortValue, setSortValue] = useLocalStorageState(scopedKey("vfx-supe-viewer-sort-value", project?.id), "");
  const [show, setShow] = useLocalStorageState(scopedKey("vfx-supe-viewer-show", project?.id), "all");
  const [showValue, setShowValue] = useLocalStorageState(scopedKey("vfx-supe-viewer-show-value", project?.id), "");

  // What can be looked at: every task, version and plate on the shots the
  // artist has a task on (anyone not linked to an artist, e.g. a
  // supervisor opening a link from Post Reports, sees every shot). Under
  // Sort by "Shot", the artist's own Needs Revision / Client Notes tasks
  // come first — that's what they need to act on.
  const rows = useMemo(() => {
    const shots = sortByShotCode(postReports).filter(
      (shot) => !currentArtist || shot.tasks.some((t) => hasAssignee(t, currentArtist.name))
    );
    return shots.flatMap((shot) => shot.tasks.map((task) => ({ shot, task })));
  }, [postReports, currentArtist?.name]);

  const sortOptions = useMemo(() => sortValueOptions(rows, sortMode), [rows, sortMode]);
  const activeValue = sortOptions.includes(sortValue) ? sortValue : sortOptions[0] ?? "";
  const entries = useMemo(() => {
    let sorted = applySort(rows, sortMode, activeValue, postReports);
    if (sortMode === "shot" && currentArtist) {
      const mine = (r) => isRevision(r.task.status) && hasAssignee(r.task, currentArtist.name);
      sorted = [...sorted.filter(mine), ...sorted.filter((r) => !mine(r))];
    }
    return buildEntries(sorted, { allVersions: true, plates: true });
  }, [rows, sortMode, activeValue, postReports, currentArtist?.name]);
  const showOptions = useMemo(() => showValueOptions(entries, show), [entries, show]);
  const activeShowValue = showOptions.some((o) => o.value === showValue) ? showValue : showOptions[0]?.value ?? "";
  const visible = useMemo(() => applyShow(entries, show, activeShowValue), [entries, show, activeShowValue]);

  const findTask = (id) => findTaskIn(postReports, id);

  // A VIEW link or a pick from the list wins, then the last shot looked at,
  // then the top of the list.
  const requested = findTaskIn(postReports, searchParams.get("task"), searchParams.get("shot"));
  const entry =
    requested ?? findTask(lastTaskId) ?? (visible[0] ? { shot: visible[0].shot, task: visible[0].task } : null);
  const urlView = requested
    ? viewFromParam(searchParams.get("version"), requested.task)
    : !findTask(lastTaskId)
      ? visible[0]?.view ?? null
      : null;

  useEffect(() => {
    if (entry && entry.task.id !== lastTaskId) setLastTaskId(entry.task.id);
  }, [entry?.task.id]);

  // null = the latest submission (default), an older version number, or "plate".
  const [view, setView] = useState(urlView);
  useEffect(() => setView(urlView), [entry?.task.id, urlView]);
  const viewingPlate = view === "plate";
  const viewingOld = typeof view === "number";
  // Whose client marks are on the player (null = the supervisor's own).
  const [clientMarksId, setClientMarksId] = useState(null);
  useEffect(() => setClientMarksId(null), [entry?.task.id, view]);
  const { can } = useRole();

  const resetPick = () => setSearchParams({});
  const currentKey = entry ? entryKeyFor(entry.task, entry.shot, view) : "";
  const listed = useMemo(() => {
    if (!entry || visible.some((e) => e.key === currentKey)) return visible;
    const kind = view === "plate" ? "plate" : "task";
    const version = view === "plate" ? null : view ?? entry.task.version;
    return [{ key: currentKey, kind, shot: entry.shot, task: entry.task, version, view }, ...visible];
  }, [visible, currentKey, entry]);
  const pickEntry = (key) => {
    const e = listed.find((x) => x.key === key);
    if (e) setSearchParams(entryParams(e));
  };
  const describe = (e) => {
    if (e.kind === "plate") return `${e.shot.shotCode} — Plate`;
    if (e.version == null) return `${e.shot.shotCode} — ${e.task.type} — nothing submitted yet`;
    const latest = e.version === e.task.version;
    const parts = [`${e.shot.shotCode} — ${e.task.type} ${versionLabel(e.task, e.version)}`];
    parts.push(
      latest
        ? taskStatusInfo(e.task.status).label
        : isSubmittedVersion(e.task, e.version)
          ? "older version"
          : "not submitted"
    );
    if (sortMode === "submitted") {
      const at = submittedAt(e.task, e.version);
      if (at) parts.push(`submitted ${formatSubmitted(at)}`);
    } else if (e.shot.dueDate) parts.push(`due ${e.shot.dueDate}`);
    return parts.join(" — ");
  };

  const { videoUrl, hqUrl, versions, videoError } = useReviewProxy(folder, entry, {
    version: viewingOld ? view : null,
  });
  const { plateUrl, plateError } = usePlateProxy(folder, entry?.shot, viewingPlate);

  // A supervisor opening a submission from the spreadsheet doesn't need an
  // artist link; only the artist's own list does.
  if (!currentArtist && !entry) {
    return (
      <div className="review">
        <div className="review-header">
          <span className="review-title">SHOT VIEWER</span>
        </div>
        <div className="card review-empty">
          Your account isn't linked to an artist yet — ask a supervisor to link you on the Team page.
        </div>
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="review">
        <div className="review-header">
          <span className="review-title">SHOT VIEWER</span>
        </div>
        <div className="card review-empty">
          Nothing to view yet — once you submit a shot in Upload Shot, its review proxy and any supe notes show up here.
        </div>
      </div>
    );
  }

  const { shot, task } = entry;
  const status = taskStatusInfo(task.status);
  const shownVersion = viewingOld ? view : task.version ?? null;
  // A shot's notes (supe notes, the supervisor's marks, the client's notes)
  // are for whoever still has work on it: anyone on the studio side, or an
  // artist with an open task on the shot. Once every one of the artist's
  // tasks on it is internally Final, they're hidden. Notes always belong to
  // the version they were left on.
  const notesVisible =
    can("studio") ||
    !currentArtist ||
    shot.tasks.some((t) => hasAssignee(t, currentArtist.name) && t.status !== "final");
  // The client's feedback, copied onto the task by the supervisors' sync.
  const clientRows = viewingPlate || !notesVisible ? [] : task.clientFeedback?.[shownVersion] ?? [];
  const clientMarks = clientRows.find((f) => f.id === clientMarksId) ?? null;
  // Only the marks drawn on the version that's actually being shown.
  const annotations =
    viewingPlate || !notesVisible
      ? []
      : clientMarks
        ? clientMarks.annotations ?? []
        : (task.annotations ?? []).filter((a) => a.version === shownVersion);
  const notesFor = versionNotes(task, shownVersion);
  const versionTag = viewingOld ? ` — ${formatVersion(shownVersion)}` : "";

  const supeNotes = viewingPlate ? null : !notesVisible ? (
    <div className="artist-review-supe">
      <span className="label">Notes</span>
      <div className="artist-review-supe-text is-empty">Your work on this shot is final, so its notes are hidden.</div>
    </div>
  ) : (
    <>
      <div className="artist-review-supe">
        <span className="label">Supe notes{versionTag}</span>
        <div className={`artist-review-supe-text${notesFor.supNote ? "" : " is-empty"}`}>
          {notesFor.supNote ||
            (viewingOld ? "No supe notes were saved on this version." : "No supe notes on this submission yet.")}
        </div>
      </div>
      {clientRows.length > 0 && (
        <div className="card review-client-feedback cfb-group artist-review-client">
          <span className="label">Client notes{versionTag}</span>
          {clientMarks && (
            <span className="review-client-marks-note">Showing {clientMarks.reviewer_name}'s marks.</span>
          )}
          {clientRows.map((f) => (
            <ClientFeedbackEntry
              key={f.id}
              feedback={f}
              addressed={shownVersion != null && task.version != null && shownVersion < task.version}
              marksShown={clientMarksId === f.id}
              onToggleMarks={() => setClientMarksId((id) => (id === f.id ? null : f.id))}
            />
          ))}
        </div>
      )}
    </>
  );
  const playerSrc = viewingPlate ? plateUrl : videoUrl;

  return (
    <div className="review artist-review">
      <div className="review-header">
        <span className="review-title">SHOT VIEWER</span>
        <span className={`pill${status.tone ? ` pill-${status.tone}` : ""}`}>{status.label}</span>
      </div>

      <FolderStatusBanner
        folder={folder}
        show={Boolean(task.reviewFile)}
        showCode={project?.showCode}
        impact="the review proxy can't be played"
      />

      {entries.length > 0 && (
        <BrowseControls
          sortMode={sortMode}
          onSortMode={(m) => {
            setSortMode(m);
            setSortValue("");
            resetPick();
          }}
          sortValue={activeValue}
          sortValueOptions={sortOptions}
          onSortValue={(v) => {
            setSortValue(v);
            resetPick();
          }}
          show={show}
          onShow={(m) => {
            setShow(m);
            setShowValue("");
            resetPick();
          }}
          showValue={activeShowValue}
          showValueOptions={showOptions}
          onShowValue={(v) => {
            setShowValue(v);
            resetPick();
          }}
          shown={visible.length}
          total={entries.length}
        />
      )}

      <div className="review-pickers">
        <select className="review-select mono" value={currentKey} onChange={(e) => pickEntry(e.target.value)}>
          {listed.map((e) => (
            <option value={e.key} key={e.key}>
              {describe(e)}
            </option>
          ))}
        </select>
        <ViewSelect
          task={task}
          choices={versionChoices(task, versions)}
          hasPlate={Boolean(shot.plate?.proxy)}
          value={view}
          onChange={setView}
        />
      </div>

      <div className="review-meta">
        <span className="pill pill-accent">{shot.shotCode}</span>
        <span className="pill">{viewingPlate ? "Plate" : task.type}</span>
        {!viewingPlate && shownVersion && <span className="pill mono">{versionLabel(task, shownVersion)}</span>}
        {viewingOld && !isSubmittedVersion(task, view) ? (
          <span className="pill pill-danger" title="This proxy is in the folder, but its upload was never submitted">
            Not submitted
          </span>
        ) : (
          view !== null && <span className="pill pill-warning">Not the latest</span>
        )}
        {shot.dueDate && <span className="review-meta-assignee">Due {shot.dueDate}</span>}
      </div>
      {!viewingPlate && sourceRenderName(task, shownVersion) && (
        <div className="review-source">
          Source render: <span className="mono">{sourceRenderName(task, shownVersion)}</span>
        </div>
      )}

      {playerSrc ? (
        // No onChange: read-only — the artist sees the marks but can't edit.
        <AnnotatedPlayer
          key={`${task.id}:${view ?? "latest"}`}
          src={playerSrc}
          // Artists get the 4K HQ when there is one, never the 6K/8K stills.
          hqSrc={viewingPlate ? null : hqUrl}
          annotations={annotations}
          notes={supeNotes}
          // The remembered frame belongs to the latest submission only.
          startFrame={view === null ? lastFrames[task.id] ?? 0 : 0}
          onFrameSettle={(frame) => {
            if (view === null && lastFrames[task.id] !== frame) {
              setLastFrames((prev) => ({ ...prev, [task.id]: frame }));
            }
          }}
        />
      ) : (
        <>
          <div className="card review-frame">
            <span>{viewingPlate ? plateError || "Loading plate…" : videoError || "Loading proxy…"}</span>
          </div>
          {supeNotes}
        </>
      )}
    </div>
  );
}
