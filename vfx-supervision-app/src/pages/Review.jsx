import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnnotatedPlayer from "../components/AnnotatedPlayer.jsx";
import ClientFeedbackEntry from "../components/ClientFeedback.jsx";
import FolderStatusBanner from "../components/FolderStatusBanner.jsx";
import { useHqRenders } from "../components/HqRenders.jsx";
import BrowseControls from "../components/BrowseControls.jsx";
import ViewSelect from "../components/ViewSelect.jsx";
import { clientProxyName, sourceRenderName, versionLabel } from "../lib/versionLabel.js";
import { applyTaskPatch, isInReview, taskStatusInfo } from "../data/taskStatus.js";
import { versionNotes, withCurrentSupNote } from "../lib/versionNotes.js";
import { assigneesLabel } from "../lib/taskAssignees.js";
import { padScene } from "../lib/folderPath.js";
import {
  formatVersion,
  getTaskReviewFolder,
  getTaskUploadFolder,
  readFileFrom,
  withFolderTimeout,
} from "../lib/fsAccess.js";
import { planDelivery, sendSubmission, setAsideSubmission } from "../lib/delivery.js";
import { listVersionRenderFiles } from "../lib/hqProxy.js";
import { scopedKey, useActiveProject } from "../lib/projects.js";
import { hasContent, loadProjectFeedback } from "../lib/reviewFeedback.js";
import { useRole } from "../lib/role.js";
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
import { useLocalStorageState } from "../lib/useLocalStorageState.js";
import { useProjectFolder } from "../lib/useProjectFolder.js";
import { isSubmittedVersion, usePlateProxy, useReviewProxy, versionChoices } from "../lib/useReviewProxy.js";
import "./Review.css";

export default function Review() {
  const project = useActiveProject();
  const { can, canFinal, canSendToClient, canSendToDi, canUndoDi, canUnfinal, finalStatus } = useRole();
  const canDecide = can("review_decide");
  const [searchParams, setSearchParams] = useSearchParams();
  const [postReports, setPostReports] = useLocalStorageState(scopedKey("vfx-supe-post-reports", project?.id), []);
  const folder = useProjectFolder(project);
  const [supNote, setSupNote] = useState("");
  const [artistNoteOpen, setArtistNoteOpen] = useState(false);
  // Where the player is (for the 6K/8K dialog's default frame) and how long the proxy is.
  const [playerFrame, setPlayerFrame] = useState(0);
  const [frameCount, setFrameCount] = useState(0);
  const [sortMode, setSortMode] = useLocalStorageState(scopedKey("vfx-supe-review-sort-v2", project?.id), "shot");
  const [sortValue, setSortValue] = useLocalStorageState(scopedKey("vfx-supe-review-sort-value", project?.id), "");
  const [show, setShow] = useLocalStorageState(scopedKey("vfx-supe-review-show", project?.id), "all");
  const [showValue, setShowValue] = useLocalStorageState(scopedKey("vfx-supe-review-show-value", project?.id), "");
  // Off: only what's waiting on a call (the review queue). On: every
  // submission, every version, and plates too — look only unless it's the
  // latest version of something still waiting on a call.
  const [showAll, setShowAll] = useLocalStorageState(scopedKey("vfx-supe-review-show-all", project?.id), false);

  // Every task still awaiting a supervisor call, one row per task (same
  // shape as Shot Board's cards) — this page's real unit is a task, not a
  // shot, same reasoning as there.
  const queue = useMemo(
    () =>
      sortByShotCode(postReports).flatMap((shot) =>
        shot.tasks.filter((t) => isInReview(t.status)).map((task) => ({ shot, task }))
      ),
    [postReports]
  );
  // Every task on every shot: their submissions (every version) and each
  // shot's plate. Tasks with nothing submitted only bring their shot's plate.
  const everything = useMemo(
    () =>
      sortByShotCode(postReports).flatMap((shot) =>
        shot.tasks.map((task) => ({ shot, task }))
      ),
    [postReports]
  );
  const pool = showAll ? everything : queue;

  // Sort by, then Show, then the list itself.
  const sortOptions = useMemo(() => sortValueOptions(pool, sortMode), [pool, sortMode]);
  // A remembered pick that has nothing listed anymore falls back to the first.
  const activeValue = sortOptions.includes(sortValue) ? sortValue : sortOptions[0] ?? "";
  const entries = useMemo(
    () => buildEntries(applySort(pool, sortMode, activeValue, postReports), { allVersions: showAll, plates: showAll }),
    [pool, sortMode, activeValue, postReports, showAll]
  );
  const showOptions = useMemo(() => showValueOptions(entries, show), [entries, show]);
  const activeShowValue = showOptions.some((o) => o.value === showValue) ? showValue : showOptions[0]?.value ?? "";
  const visible = useMemo(() => applyShow(entries, show, activeShowValue), [entries, show, activeShowValue]);

  // A deep link (Post Reports / Shot Board "Review →") always opens its
  // task, even if the current filter would otherwise hide it. Anything
  // that isn't waiting on a call opens look-only.
  const requested = findTaskIn(postReports, searchParams.get("task"), searchParams.get("shot"));
  const current = requested ?? (visible[0] ? { shot: visible[0].shot, task: visible[0].task } : null);
  const urlView = requested ? viewFromParam(searchParams.get("version"), requested.task) : visible[0]?.view ?? null;

  const resetPick = () => setSearchParams({});
  const changeSortMode = (mode) => {
    setSortMode(mode);
    setSortValue("");
    resetPick();
  };
  const changeSortValue = (value) => {
    setSortValue(value);
    resetPick();
  };
  const changeShow = (mode) => {
    setShow(mode);
    setShowValue("");
    resetPick();
  };
  const changeShowValue = (value) => {
    setShowValue(value);
    resetPick();
  };

  // The note field always mirrors whatever's already saved on the task
  // being looked at — switching shots shouldn't drag a half-typed note
  // from the last one along with it.
  useEffect(() => {
    // This version's own note — never one left on an earlier version.
    setSupNote(current ? versionNotes(current.task, current.task.version ?? null).supNote ?? "" : "");
    setArtistNoteOpen(false);
  }, [current?.task.id]);

  // What's on screen: null = the latest submission (the default, and the
  // only one that can be marked up or approved), an older version number,
  // or "plate". Older versions and the plate are look-only. Follows the
  // list pick (?version=), and the version picker beside it.
  const [view, setView] = useState(urlView);
  useEffect(() => setView(urlView), [current?.task.id, urlView]);
  const viewingPlate = view === "plate";
  const viewingOld = typeof view === "number";
  const isLatest = !viewingPlate && !viewingOld;
  // A proxy in the folder whose upload never got its Submit click.
  const viewingNotSubmitted = viewingOld && Boolean(current) && !isSubmittedVersion(current.task, view);
  // Only the latest version of something still waiting on a call can be
  // marked up or decided on.
  const decidable = Boolean(current) && isLatest && isInReview(current.task.status);

  // The list as shown, with whatever's on screen added at the top if the
  // current filters would hide it.
  const currentKey = current ? entryKeyFor(current.task, current.shot, view) : "";
  const listed = useMemo(() => {
    if (!current || visible.some((e) => e.key === currentKey)) return visible;
    const kind = view === "plate" ? "plate" : "task";
    const version = view === "plate" ? null : view ?? current.task.version;
    return [{ key: currentKey, kind, shot: current.shot, task: current.task, version, view }, ...visible];
  }, [visible, currentKey, current]);

  const pickEntry = (key) => {
    const entry = listed.find((e) => e.key === key);
    if (entry) setSearchParams(entryParams(entry));
  };

  const describe = (e) => {
    if (e.kind === "plate") return `${e.shot.shotCode} — Plate`;
    if (e.version == null) return `${e.shot.shotCode} — ${e.task.type} — nothing submitted yet`;
    const latest = e.version === e.task.version;
    const parts = [`${e.shot.shotCode} — ${e.task.type}${e.version ? ` ${versionLabel(e.task, e.version)}` : ""}`];
    if (latest) parts.push(taskStatusInfo(e.task.status).label);
    else parts.push(isSubmittedVersion(e.task, e.version) ? "older version" : "not submitted");
    parts.push(assigneesLabel(e.task));
    if (sortMode === "submitted") {
      const at = submittedAt(e.task, e.version);
      if (at) parts.push(`submitted ${formatSubmitted(at)}`);
    } else if (e.shot.dueDate) parts.push(`due ${e.shot.dueDate}`);
    return parts.join(" — ");
  };

  const { videoUrl, hqUrl, reviewDir, versions, videoError } = useReviewProxy(folder, current, {
    version: viewingOld ? view : null,
  });
  const { plateUrl, plateError } = usePlateProxy(folder, current?.shot, viewingPlate);

  // Client feedback from review links, refetched when the task changes so
  // new notes show up without a reload. Quietly absent if migration 006
  // hasn't been run or the role can't read it.
  const [clientFeedback, setClientFeedback] = useState([]);
  const [clientMarksId, setClientMarksId] = useState(null);
  useEffect(() => {
    if (!project?.id) return;
    let cancelled = false;
    loadProjectFeedback(project.id)
      .then((rows) => !cancelled && setClientFeedback(rows.filter(hasContent)))
      .catch(() => !cancelled && setClientFeedback([]));
    return () => {
      cancelled = true;
    };
  }, [project?.id, current?.task.id]);

  const updateCurrentTask = (patch) => {
    if (!current) return;
    setPostReports((prev) =>
      prev.map((s) =>
        s.id === current.shot.id
          ? { ...s, tasks: s.tasks.map((t) => (t.id === current.task.id ? applyTaskPatch(t, patch) : t)) }
          : s
      )
    );
  };

  // Annotations live on the task, each tagged with the proxy version it was
  // drawn on, so a new submission starts clean while older marks are kept.
  const currentVersion = current?.task.version ?? null;
  const shownVersion = viewingOld ? view : currentVersion;
  const versionAnnotations = (current?.task.annotations ?? []).filter((a) => a.version === shownVersion);

  const shownClientFeedback =
    current && !viewingPlate
      ? clientFeedback.filter(
          (f) =>
            f.shot_code === current.shot.shotCode &&
            f.task_type === current.task.type &&
            String(f.version) === String(shownVersion)
        )
      : [];
  const clientMarks = shownClientFeedback.find((f) => f.id === clientMarksId) ?? null;
  useEffect(() => {
    setClientMarksId(null);
  }, [current?.task.id, view]);
  const saveAnnotations = (list) => {
    const others = (current.task.annotations ?? []).filter((a) => a.version !== currentVersion);
    updateCurrentTask({ annotations: [...others, ...list.map((a) => ({ ...a, version: currentVersion }))] });
  };

  // Applies fn to one task by id — used by HQ renders, which can finish
  // after the reviewer has moved on to a different task.
  const patchTaskById = (shotId, taskId) => (fn) =>
    setPostReports((prev) =>
      prev.map((s) => (s.id === shotId ? { ...s, tasks: s.tasks.map((t) => (t.id === taskId ? fn(t) : t)) } : s))
    );

  const hq = useHqRenders({
    shot: current?.shot,
    task: current?.task,
    rootHandle: folder.rootHandle,
    reviewDir,
    folderConnected: folder.status === "connected",
    currentFrame: playerFrame,
    frameCount,
    patchTask: current ? patchTaskById(current.shot.id, current.task.id) : () => {},
  });

  // Saved onto the current version's history entry too, so it stays with
  // that version once the artist resubmits.
  const saveNote = () => {
    if (!current) return;
    setPostReports((prev) =>
      prev.map((s) =>
        s.id === current.shot.id
          ? { ...s, tasks: s.tasks.map((t) => (t.id === current.task.id ? withCurrentSupNote(t, supNote) : t)) }
          : s
      )
    );
  };

  // Acting on a task drops it out of the pending queue — clear the
  // selection so the picker falls back to whatever's next instead of
  // pointing at a task id that's no longer in the list. Whatever is typed
  // in Supe notes is saved with it: Revise/Final used to drop an unsaved
  // note, since moving on to the next task clears the box.
  const act = (status, extra = {}) => {
    if (!current) return;
    setPostReports((prev) =>
      prev.map((s) =>
        s.id === current.shot.id
          ? {
              ...s,
              tasks: s.tasks.map((t) =>
                t.id === current.task.id ? applyTaskPatch(withCurrentSupNote(t, supNote), { status, ...extra }) : t
              ),
            }
          : s
      )
    );
    setFinaled(
      status === "final"
        ? { shotId: current.shot.id, taskId: current.task.id, label: `${current.shot.shotCode} ${current.task.type}` }
        : null
    );
    setSearchParams({});
  };

  // The task just finaled here: it leaves the list at once, so a message
  // stays up with a way to take it back.
  const [finaled, setFinaled] = useState(null);
  // Unfinal on a finaled task opened here asks first; this is the task id.
  const [unfinalAsk, setUnfinalAsk] = useState(null);
  // Back to Pending, and kept on screen so the next call can be made.
  const unfinal = (shotId, taskId) => {
    patchTaskById(shotId, taskId)((t) => (canUnfinal(t.status) ? applyTaskPatch(t, { status: "pending" }) : t));
    setFinaled(null);
    setUnfinalAsk(null);
    setSearchParams({ task: taskId, shot: shotId });
  };

  // Pending DI Approval first asks whether to create the full-res version.
  // No: only the status changes (submission.tracked), nothing is copied.
  // Yes: builds submissions/<shot>/{full_res,proxy}/ in the project folder. The version's full-res files (render/v###/) are checked
  // for missing / empty frames, renamed <shot>_v###.<frame>.<ext> and
  // copied into full_res/; its review proxy goes into proxy/. Anything an
  // earlier send left there is moved to zzz_superseded/, never deleted. The
  // status only changes once the copy has worked. Logic in lib/delivery.js.
  const [diBusy, setDiBusy] = useState(false);
  const [diStage, setDiStage] = useState("");
  const [diError, setDiError] = useState("");
  // { taskId, plan, legacy, proxyFile } while the supervisor decides
  // whether to send a version whose frames failed the completeness check.
  const [diConfirm, setDiConfirm] = useState(null);
  // The question on screen: "send" (create full-res?), "undo", or null.
  const [diAsk, setDiAsk] = useState(null);
  // What the last send did — stays up after the task leaves the queue.
  const [diNotice, setDiNotice] = useState("");
  useEffect(() => {
    setDiError("");
    setDiConfirm(null);
    setDiAsk(null);
  }, [current?.task.id]);

  // Reads the proxy + the version's full-res files and plans the copy.
  const prepareDi = async () => {
    const { shot, task } = current;
    if (folder.status !== "connected" || !folder.rootHandle) {
      throw new Error("connect the project folder first — the submission folder is made there.");
    }
    const taskArgs = { scene: padScene(shot.scene), shotCode: shot.shotCode, taskType: task.type };
    const reviewDir = await withFolderTimeout(getTaskReviewFolder(folder.rootHandle, taskArgs, { create: false }));
    let proxyFile;
    try {
      proxyFile = await withFolderTimeout(readFileFrom(reviewDir, task.reviewFile));
    } catch (err) {
      if (err?.name === "NotFoundError") throw new Error("this version's review proxy isn't in the project folder.");
      throw err;
    }
    const renderRoot = await withFolderTimeout(getTaskUploadFolder(folder.rootHandle, taskArgs));
    let { files, legacy } = renderRoot ? await listVersionRenderFiles(renderRoot, task.version) : { files: [], legacy: true };
    // Before version folders, render/ was shared by every version: only the
    // files recorded for this version count, and with none recorded there's
    // nothing safe to send (full-res stays a by-hand job for those).
    if (legacy) {
      const recorded = new Set(task.sourceFiles?.[task.version]?.names ?? []);
      files = files.filter((f) => recorded.has(f.name));
    }
    const plan = files.length ? planDelivery(shot.shotCode, task.version, files) : null;
    return { taskId: task.id, plan, legacy, proxyFile };
  };

  const runDi = async ({ plan, legacy, proxyFile }) => {
    const { shot, task } = current;
    // submissions/ is what goes out, so no internal version number in there.
    const proxyFileName = clientProxyName(task.reviewFile);
    const result = await sendSubmission(folder.rootHandle, shot.shotCode, {
      plan,
      proxy: { name: proxyFileName, file: proxyFile },
      onProgress: (stage, fraction) =>
        setDiStage(fraction == null ? stage : `${stage} ${Math.round(fraction * 100)}%`),
    });
    act("pending_di", {
      submission: {
        path: `${result.path}/proxy/${proxyFileName}`,
        folder: result.path,
        version: task.version,
        at: new Date().toISOString(),
        fullRes: plan?.items.length
          ? { ...plan.summary, label: plan.main.label, fromLooseRender: legacy || undefined }
          : null,
        problems: plan?.problems.length ? plan.problems : undefined,
        superseded: result.superseded ?? undefined,
      },
    });
    const what = plan?.items.length
      ? `${plan.items.length} full-res file${plan.items.length === 1 ? "" : "s"} (${plan.main.label}) + the proxy`
      : "the proxy only — no full-res files were found for this version, add them by hand";
    setDiNotice(
      `${shot.shotCode} ${task.type} ${formatVersion(task.version)} → ${result.path}/: ${what}.` +
        (legacy && plan?.items.length
          ? " Taken from the loose files in render/ recorded for this version — check they're the right frames."
          : "") +
        (result.superseded ? ` The earlier submission was moved to ${result.superseded}/.` : "")
    );
  };

  const withDiBusy = async (work) => {
    if (!current || diBusy) return;
    setDiBusy(true);
    setDiAsk(null);
    setDiError("");
    setDiNotice("");
    try {
      await work();
    } catch (err) {
      setDiError(`Couldn't build the submission folder: ${err?.message ?? err}`);
    } finally {
      setDiBusy(false);
      setDiStage("");
    }
  };

  const sendToDi = () =>
    withDiBusy(async () => {
      setDiStage("Checking the full-res files…");
      const prepared = await prepareDi();
      if (prepared.plan?.problems.length) {
        setDiConfirm(prepared);
        return;
      }
      await runDi(prepared);
    });

  // Pending DI without creating anything: just the status.
  const trackDi = () => {
    if (!current || diBusy) return;
    const { shot, task } = current;
    setDiAsk(null);
    setDiError("");
    act("pending_di", { submission: { tracked: true, version: task.version, at: new Date().toISOString(), fullRes: null } });
    setDiNotice(`${shot.shotCode} ${task.type} ${formatVersion(task.version)} is Pending DI Approval. No files were copied.`);
  };

  // Back to Client Approved. What was copied for it is moved to
  // zzz_superseded/ so it can't end up in a later delivery — unless it
  // already went out, or another task on the shot is waiting in the same
  // folder. A folder problem never blocks the undo; it's reported instead.
  const undoDi = async () => {
    if (!current || diBusy) return;
    const { shot, task } = current;
    const inSubmissions = (t) =>
      t.status === "pending_di" && t.submission && !t.submission.tracked && t.delivery?.submissionAt !== t.submission.at;
    const label = `${shot.shotCode} ${task.type}`;
    let files = "";
    setDiAsk(null);
    setDiError("");
    setDiNotice("");
    if (inSubmissions(task)) {
      const where = task.submission.folder ?? "the submissions folder";
      if (shot.tasks.some((t) => t.id !== task.id && inSubmissions(t))) {
        files = ` Its files are still in ${where}/, which another task on this shot is using.`;
      } else {
        setDiBusy(true);
        setDiStage("Moving its files aside…");
        try {
          if (folder.status !== "connected" || !folder.rootHandle) throw new Error("the project folder isn't connected");
          const moved = await setAsideSubmission(folder.rootHandle, shot.shotCode);
          if (moved) files = ` Its files were moved to ${moved}/.`;
        } catch (err) {
          files = ` Its files couldn't be moved aside (${err?.message ?? err}), so check ${where}/ by hand.`;
        } finally {
          setDiBusy(false);
          setDiStage("");
        }
      }
    } else if (task.submission && !task.submission.tracked) {
      files = ` It was already in delivery ${task.delivery.name}; those files weren't touched.`;
    }
    patchTaskById(shot.id, task.id)((t) =>
      t.status === "pending_di" ? applyTaskPatch(t, { status: "client_approved", submission: undefined }) : t
    );
    setDiNotice(`${label} is back to Client Approved.${files}`);
    setSearchParams({ task: task.id, shot: shot.id });
  };

  const sendToDiAnyway = () =>
    withDiBusy(async () => {
      const prepared = diConfirm;
      setDiConfirm(null);
      if (prepared?.taskId === current?.task.id) await runDi(prepared);
    });

  const shownNotes = current ? versionNotes(current.task, shownVersion) : {};

  const clientFeedbackBox = shownClientFeedback.length > 0 && (
    <div className="card review-client-feedback cfb-group">
      <span className="label">Client feedback — {formatVersion(shownVersion)}</span>
      {clientMarks && <span className="review-client-marks-note">Showing {clientMarks.reviewer_name}'s marks — look only.</span>}
      {shownClientFeedback.map((f) => (
        <ClientFeedbackEntry
          key={f.id}
          feedback={f}
          addressed={shownVersion != null && current.task.version != null && shownVersion < current.task.version}
          marksShown={clientMarksId === f.id}
          onToggleMarks={() => setClientMarksId((id) => (id === f.id ? null : f.id))}
        />
      ))}
    </div>
  );

  // The latest version's supe note is editable; an older one's is shown as
  // it was left.
  const supeNotesBox = isLatest ? (
    <div className="review-note">
      <span className="label">Supe notes</span>
      <textarea placeholder="Notes for the artist…" value={supNote} onChange={(e) => setSupNote(e.target.value)} />
    </div>
  ) : (
    <div className="review-note">
      <span className="label">Supe notes — {formatVersion(shownVersion)}</span>
      <div className={`review-note-readonly${shownNotes.supNote ? "" : " is-empty"}`}>
        {shownNotes.supNote || "No supe notes were saved on this version."}
      </div>
    </div>
  );

  // Normal view: everything stacked. Full screen: a small Supe notes box
  // plus an "Artist note" toggle that pops the note up over the picture,
  // so the bottom row stays short and the video gets the room.
  const renderNotes = (fullscreen) =>
    !current || viewingPlate ? null : fullscreen ? (
      <>
        {supeNotesBox}
        <div className="review-artist-toggle">
          <button
            className="aplayer-btn"
            disabled={!shownNotes.artistNote}
            onClick={() => setArtistNoteOpen((o) => !o)}
          >
            {shownNotes.artistNote ? `Artist note ${artistNoteOpen ? "▾" : "▴"}` : "No artist note"}
          </button>
          {artistNoteOpen && shownNotes.artistNote && (
            <div className="review-artist-popup">
              <span className="label">Artist's version note</span>
              <div>{shownNotes.artistNote}</div>
            </div>
          )}
        </div>
      </>
    ) : (
      <div className="review-notes">
        {shownNotes.artistNote && (
          <div className="card review-version-note">
            <span className="label">Artist's version note</span>
            <br />
            {shownNotes.artistNote}
          </div>
        )}
        {supeNotesBox}
        {clientFeedbackBox}
      </div>
    );

  // Marking up and approving only ever apply to the latest submission —
  // looking at an older version or the plate swaps them for a way back.
  const actions =
    current &&
    (isLatest && !decidable ? (
      <>
        {hq.buttons}
        {hq.dialog}
        <div className="review-viewing-other">
          <span>
            {taskStatusInfo(current.task.status).label} — look only
            {canUnfinal(current.task.status) ? ". Unfinal it to make changes." : ", nothing to decide here."}
          </span>
          {canUnfinal(current.task.status) &&
            (unfinalAsk === current.task.id ? (
              <div className="review-unfinal">
                <span>Send it back to Pending?</span>
                <div className="btn btn-danger" onClick={() => unfinal(current.shot.id, current.task.id)}>
                  Unfinal
                </div>
                <div className="btn btn-secondary" onClick={() => setUnfinalAsk(null)}>
                  Cancel
                </div>
              </div>
            ) : (
              <div className="btn btn-secondary" onClick={() => setUnfinalAsk(current.task.id)}>
                Unfinal
              </div>
            ))}
        </div>
      </>
    ) : isLatest ? (
      <>
        {hq.buttons}
        {hq.dialog}
        <div className="review-actions">
          <div className="btn btn-secondary" onClick={saveNote}>
            Save note
          </div>
          {canDecide && (
            <>
              <div className="btn btn-danger" onClick={() => act("needs_revision")}>
                Revise
              </div>
              {canSendToClient(current.task.status) && (
                <div
                  className="btn btn-secondary"
                  onClick={() => act("client_review")}
                  title="Approved internally: send it to the client before it's finaled"
                >
                  Client Review
                </div>
              )}
              {canSendToDi(current.task.status) && current.task.reviewFile && (
                <div
                  className={`btn btn-secondary${diBusy || diConfirm || diAsk ? " is-disabled" : ""}`}
                  onClick={diConfirm || diAsk ? undefined : () => setDiAsk("send")}
                  title="Client approved: wait on DI. Asks whether to create the full-res version"
                >
                  {diBusy ? diStage || "Building submission…" : "Pending DI Approval"}
                </div>
              )}
              {canUndoDi(current.task.status) && (
                <div
                  className={`btn btn-secondary${diBusy || diAsk ? " is-disabled" : ""}`}
                  onClick={diAsk ? undefined : () => setDiAsk("undo")}
                  title="Take back Pending DI Approval: the task goes back to Client Approved"
                >
                  {diBusy ? diStage || "Undoing…" : "Undo Pending DI"}
                </div>
              )}
              {canFinal(current.task.status) && (
                <div
                  className="btn btn-primary"
                  onClick={() => act(finalStatus)}
                  title={finalStatus === "final" ? "Delivered to editorial — completely done" : undefined}
                >
                  {finalStatus === "comp_approved" ? "Comp Approve" : "Final"}
                </div>
              )}
            </>
          )}
        </div>
        {diAsk === "send" && (
          <div className="review-di-confirm review-di-ask">
            <span className="review-di-confirm-title">Create the full-res version?</span>
            <p>
              <b>Yes</b> copies {formatVersion(current.task.version)}'s full-res render and its proxy into
              submissions/{current.shot.shotCode}/. <b>No</b> only marks it Pending DI Approval; nothing is copied.
            </p>
            <div className="review-di-confirm-actions">
              <div className="btn btn-secondary" onClick={() => setDiAsk(null)}>
                Cancel
              </div>
              <div className="btn btn-secondary" onClick={trackDi}>
                No, just track it
              </div>
              <div className="btn btn-primary" onClick={sendToDi}>
                Yes, create full-res
              </div>
            </div>
          </div>
        )}
        {diAsk === "undo" && (
          <div className="review-di-confirm review-di-ask">
            <span className="review-di-confirm-title">Send it back to Client Approved?</span>
            <div className="review-di-confirm-actions">
              <div className="btn btn-secondary" onClick={() => setDiAsk(null)}>
                Cancel
              </div>
              <div className="btn btn-danger" onClick={undoDi}>
                Undo Pending DI
              </div>
            </div>
          </div>
        )}
        {diConfirm && (
          <div className="review-di-confirm">
            <span className="review-di-confirm-title">
              {formatVersion(current.task.version)}'s full-res files failed the completeness check:
            </span>
            <ul>
              {diConfirm.plan.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <div className="review-di-confirm-actions">
              <div className="btn btn-secondary" onClick={() => setDiConfirm(null)}>
                Cancel
              </div>
              <div className="btn btn-primary" onClick={sendToDiAnyway}>
                Send anyway
              </div>
            </div>
          </div>
        )}
        {diError && <div className="review-di-error">{diError}</div>}
        {diNotice && (
          <div className="review-di-notice">
            <span>{diNotice}</span>
            <span className="review-di-notice-close" onClick={() => setDiNotice("")} title="Dismiss">
              ×
            </span>
          </div>
        )}
      </>
    ) : (
      <div className="review-viewing-other">
        <span>
          {viewingNotSubmitted
            ? `${formatVersion(view)} is in the project folder but was never submitted, so it can't be reviewed yet. Finish it in Upload Shot: Overwrite ${formatVersion(view)}, pick the render again, then Submit.`
            : `Viewing ${viewingPlate ? "the plate" : formatVersion(view)} — look only.`}
        </span>
        <div className="btn btn-secondary" onClick={() => setView(null)}>
          Back to latest
        </div>
      </div>
    ));

  const playerSrc = viewingPlate ? plateUrl : videoUrl;
  const loadMessage = viewingPlate
    ? plateError || "Loading plate…"
    : videoError || (current?.task.reviewFile ? "Loading proxy…" : "No review proxy for this submission.");

  return (
    <div className="review">
      <div className="review-header">
        <span className="review-title">REVIEW &amp; DAILIES</span>
        <span className="pill">{queue.length} pending</span>
      </div>

      <FolderStatusBanner
        folder={folder}
        show={pool.some(({ task }) => task.reviewFile)}
        showCode={project?.showCode}
        impact="review proxies can't be played"
      />

      {finaled && (
        <div className="review-finaled-notice">
          <span>{finaled.label} marked Final.</span>
          <div className="btn btn-secondary" onClick={() => unfinal(finaled.shotId, finaled.taskId)}>
            Unfinal
          </div>
          <span className="review-di-notice-close" onClick={() => setFinaled(null)} title="Dismiss">
            ×
          </span>
        </div>
      )}

      {!everything.some((r) => r.task.version != null) && <div className="card review-empty">Nothing has been submitted yet.</div>}
      {everything.length > 0 && queue.length === 0 && !showAll && (
        <div className="card review-empty">
          Nothing waiting on supervisor review right now. Turn on <b>Show everything</b> to look back at earlier work.
        </div>
      )}

      {everything.length > 0 && (
        <BrowseControls
          sortMode={sortMode}
          onSortMode={changeSortMode}
          sortValue={activeValue}
          sortValueOptions={sortOptions}
          onSortValue={changeSortValue}
          show={show}
          onShow={changeShow}
          showValue={activeShowValue}
          showValueOptions={showOptions}
          onShowValue={changeShowValue}
          shown={visible.length}
          total={entries.length}
          extra={
            <label className="review-show-all">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => {
                  setShowAll(e.target.checked);
                  resetPick();
                }}
              />
              Show everything
            </label>
          }
        />
      )}

      {current && (
        <>
          <div className="review-pickers">
            <select className="review-select mono" value={currentKey} onChange={(e) => pickEntry(e.target.value)}>
              {listed.map((e) => (
                <option value={e.key} key={e.key}>
                  {describe(e)}
                </option>
              ))}
            </select>
            <ViewSelect
              task={current.task}
              choices={versionChoices(current.task, versions)}
              hasPlate={Boolean(current.shot.plate?.proxy)}
              value={view}
              onChange={setView}
            />
          </div>

          <div className="review-meta">
            <span className="pill pill-accent">{current.shot.shotCode}</span>
            <span className="pill">{viewingPlate ? "Plate" : current.task.type}</span>
            {!viewingPlate && shownVersion && <span className="pill mono">{versionLabel(current.task, shownVersion)}</span>}
            {viewingNotSubmitted ? (
              <span className="pill pill-danger">Not submitted</span>
            ) : (
              !isLatest && <span className="pill pill-warning">Not the latest</span>
            )}
            {current.task.status === "comp_approved" && (
              <span className="pill pill-info">Comp approved — awaiting VFX Sup</span>
            )}
            {current.task.status === "client_review" && <span className="pill pill-client">Pending client review</span>}
            <span className="review-meta-assignee">{assigneesLabel(current.task)}</span>
          </div>
          {!viewingPlate && sourceRenderName(current.task, shownVersion) && (
            <div className="review-source">
              Source render: <span className="mono">{sourceRenderName(current.task, shownVersion)}</span>
            </div>
          )}

          {playerSrc ? (
            // The notes panel goes inside the player so it follows it into
            // full screen (as a side column) instead of being left behind.
            <AnnotatedPlayer
              key={`${current.task.id}:${view ?? "latest"}`}
              src={playerSrc}
              hqSrc={viewingPlate ? null : hqUrl}
              uhqRenders={isLatest ? hq.uhqRenders : []}
              loadUhqFrame={hq.loadUhqFrame}
              onDeleteUhq={hq.requestDeleteUhq}
              onFrameSettle={setPlayerFrame}
              onFrameCount={setFrameCount}
              annotations={viewingPlate ? [] : clientMarks ? clientMarks.annotations : versionAnnotations}
              onChange={decidable && !clientMarks ? saveAnnotations : undefined}
              notes={renderNotes}
              actions={actions}
            />
          ) : (
            <>
              <div className="card review-frame">
                <span>{loadMessage}</span>
              </div>
              {renderNotes(false)}
              {actions}
            </>
          )}
        </>
      )}
    </div>
  );
}
