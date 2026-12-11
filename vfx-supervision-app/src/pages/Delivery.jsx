import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import sfxLogo from "../../logo/SuperiorFX_logo_003.jpg";
import FolderStatusBanner from "../components/FolderStatusBanner.jsx";
import {
  createDelivery,
  DELIVERIES_FOLDER,
  formatBytes,
  formatFrames,
  nextDeliveryName,
} from "../lib/delivery.js";
import { formatVersion, SUBMISSIONS_FOLDER, withFolderTimeout } from "../lib/fsAccess.js";
import { scopedKey, useActiveProject, useProjects } from "../lib/projects.js";
import { useRole } from "../lib/role.js";
import { sortByShotCode } from "../lib/sortShots.js";
import { useLocalStorageState } from "../lib/useLocalStorageState.js";
import { useProjectFolder } from "../lib/useProjectFolder.js";
import "./Delivery.css";

// Delivery (Post-Production). Pending DI Approval stages each shot in
// submissions/<shot>/; not every one goes out the day it's approved. Here
// the shots going out together are ticked and Create delivery moves them
// into one dated folder, deliveries/<YYYY-MM-DD>/<shot>/ (…_02 for a second
// one that day). Statuses don't change — Final stays a separate click.
//
// Records live on the project (project.deliveries[]) and on each task
// (task.delivery { id, name, at, submissionAt }); a task is ready again
// once it's sent to DI again (a newer task.submission.at).
// project.deliverySheet remembers whether this project wants a delivery
// sheet (.xlsx) saved into each delivery folder — off for GOTP.

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString() : "");
const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: "short", timeStyle: "short" }) : "";

const isReady = (task) =>
  task.status === "pending_di" && task.submission && task.delivery?.submissionAt !== task.submission.at;

// Marked Pending DI with "don't create full-res": nothing in submissions/.
const isTracked = (task) => Boolean(task.submission?.tracked);

async function buildSheet(project, delivery) {
  const { buildStyledWorkbookBlob } = await import("../lib/xlsx.js");
  const logoBuffer = await fetch(sfxLogo).then((res) => res.arrayBuffer());
  const columns = [
    { header: "Shot", width: 14 },
    { header: "Task", width: 16 },
    { header: "Version", width: 10 },
    { header: "Frame range", width: 16 },
    { header: "Frames", width: 9 },
    { header: "Files", width: 9 },
    { header: "Format", width: 9 },
    { header: "Size", width: 12 },
    { header: "Sent to DI", width: 14 },
  ];
  const rows = delivery.shots.map((s) => [
    s.shotCode,
    s.tasks.map((t) => t.type).join(", "),
    s.tasks.map((t) => formatVersion(t.version)).join(", "),
    s.summary?.kind === "seq" ? `${s.summary.firstFrame}-${s.summary.lastFrame}` : s.summary?.kind === "vid" ? "video" : "",
    s.summary?.frameCount ?? "",
    s.fileCount || "",
    s.summary?.ext?.toUpperCase() ?? "",
    formatBytes(s.bytes),
    fmtDate(s.sentToDiAt),
  ]);
  return buildStyledWorkbookBlob({
    sheetName: "Delivery",
    title: `${project?.name || project?.showCode || "Project"} — Delivery ${delivery.name}`,
    subtitle: `${delivery.shots.length} shot${delivery.shots.length === 1 ? "" : "s"} — ${fmtDateTime(
      delivery.at
    )} — Superior-FX`,
    columns,
    rows,
    logoBuffer,
  });
}

const sheetName = (project, delivery) => `${project?.showCode || "delivery"}_delivery_${delivery.name}.xlsx`;

export default function Delivery() {
  const project = useActiveProject();
  const [, setProjects] = useProjects();
  const [postReports, setPostReports] = useLocalStorageState(scopedKey("vfx-supe-post-reports", project?.id), []);
  const folder = useProjectFolder(project);
  const { can, finalStatus, profile } = useRole();
  const canDeliver = can("manage_projects") || finalStatus === "final";

  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const deliveries = project?.deliveries ?? [];
  const withSheet = Boolean(project?.deliverySheet);

  // One row per shot (submissions/ is per shot), with its tasks waiting.
  const ready = useMemo(
    () =>
      sortByShotCode(postReports)
        .map((shot) => ({ shot, tasks: shot.tasks.filter(isReady) }))
        .filter((r) => r.tasks.length > 0),
    [postReports]
  );
  const selectedRows = ready.filter((r) => selected.has(r.shot.id));
  const allSelected = ready.length > 0 && selectedRows.length === ready.length;

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(ready.map((r) => r.shot.id)));

  const patchProject = (patch) =>
    setProjects((prev) => prev.map((p) => (p.id === project.id ? { ...p, ...patch(p) } : p)));

  const create = async () => {
    if (busy || selectedRows.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (folder.status !== "connected" || !folder.rootHandle) {
        throw new Error("Connect the project folder first — the delivery folder is made there.");
      }
      setStage("Preparing…");
      const name = await withFolderTimeout(
        nextDeliveryName(
          folder.rootHandle,
          deliveries.map((d) => d.name)
        )
      );
      const rows = selectedRows;
      const result = await createDelivery(
        folder.rootHandle,
        name,
        rows.map((r) => ({ shotCode: r.shot.shotCode, version: Math.max(...r.tasks.map((t) => t.version ?? 0)), tracked: r.tasks.every(isTracked) })),
        { onProgress: setStage }
      );
      if (result.done.length === 0) throw new Error(result.error ?? "Nothing was moved.");

      const at = new Date().toISOString();
      const id = crypto.randomUUID();
      const trackedCount = rows.filter((r) => r.tasks.every(isTracked)).length;
      const doneCodes = new Set(result.done.map((d) => d.shotCode));
      const delivered = rows.filter((r) => doneCodes.has(r.shot.shotCode));
      const record = {
        id,
        name,
        at,
        by: profile?.name || profile?.email || undefined,
        path: result.path,
        sheet: withSheet || undefined,
        shots: delivered.map(({ shot, tasks }) => {
          const moved = result.done.find((d) => d.shotCode === shot.shotCode);
          return {
            shotId: shot.id,
            shotCode: shot.shotCode,
            tasks: tasks.map((t) => ({ id: t.id, type: t.type, version: t.version })),
            fileCount: moved.fileCount,
            bytes: moved.bytes,
            summary: moved.summary,
            sentToDiAt: tasks.map((t) => t.submission.at).sort().at(-1),
          };
        }),
      };

      // Record what actually moved before anything else can fail.
      patchProject((p) => ({ deliveries: [...(p.deliveries ?? []), record] }));
      const deliveredTaskIds = new Set(delivered.flatMap((r) => r.tasks.map((t) => t.id)));
      setPostReports((prev) =>
        prev.map((s) =>
          s.tasks.some((t) => deliveredTaskIds.has(t.id))
            ? {
                ...s,
                tasks: s.tasks.map((t) =>
                  deliveredTaskIds.has(t.id)
                    ? { ...t, delivery: { id, name, at, submissionAt: t.submission.at } }
                    : t
                ),
              }
            : s
        )
      );
      setSelected(new Set());

      let sheetNote = "";
      if (withSheet) {
        try {
          setStage("Saving the delivery sheet…");
          const blob = await buildSheet(project, record);
          const dir = await (await folder.rootHandle.getDirectoryHandle(DELIVERIES_FOLDER)).getDirectoryHandle(name);
          const handle = await dir.getFileHandle(sheetName(project, record), { create: true });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          sheetNote = " Delivery sheet saved in it.";
        } catch (err) {
          sheetNote = ` The delivery sheet couldn't be saved (${err?.message ?? err}) — download it below.`;
        }
      }
      setNotice(
        `${result.path}/ made with ${delivered.length} shot${delivered.length === 1 ? "" : "s"}.${
          trackedCount ? ` ${trackedCount} tracked only: no files were moved for ${trackedCount === 1 ? "it" : "them"}.` : ""
        }${sheetNote}`
      );
      if (result.error) {
        setError(`Stopped partway — ${result.error}. The shots listed above were delivered; the rest are still ready.`);
      }
    } catch (err) {
      setError(`Couldn't create the delivery: ${err?.message ?? err}`);
    } finally {
      setBusy(false);
      setStage("");
    }
  };

  const downloadSheet = async (delivery) => {
    try {
      const { downloadBlob } = await import("../lib/xlsx.js");
      downloadBlob(await buildSheet(project, delivery), sheetName(project, delivery));
    } catch (err) {
      setError(`Couldn't make the delivery sheet: ${err?.message ?? err}`);
    }
  };

  if (!project) {
    return (
      <div className="delivery">
        <div className="card delivery-intro">
          Pick a project on <Link to="/">Home</Link> first.
        </div>
      </div>
    );
  }

  return (
    <div className="delivery">
      <div className="delivery-header">
        <span className="delivery-title">DELIVERY</span>
        <span className="pill">{ready.length} ready</span>
      </div>

      <FolderStatusBanner
        folder={folder}
        show
        showCode={project.showCode}
        impact="deliveries can't be made"
      />

      <div className="card delivery-intro">
        Shots sent with <strong>Pending DI Approval</strong> wait here in <code>{SUBMISSIONS_FOLDER}/&lt;shot&gt;/</code>.
        Tick the ones going out, then <strong>Create delivery</strong>: they're moved into one dated folder,{" "}
        <code>{DELIVERIES_FOLDER}/YYYY-MM-DD/&lt;shot&gt;/</code>. Shots marked <strong>tracked only</strong> had no
        full-res created: they're listed in the delivery, with no files moved. Statuses don't change — click <strong>Final</strong>{" "}
        yourself once editorial has them.
      </div>

      {error && <div className="card delivery-error">{error}</div>}
      {notice && (
        <div className="card delivery-notice">
          <span>{notice}</span>
          <span className="delivery-notice-close" onClick={() => setNotice("")} title="Dismiss">
            ×
          </span>
        </div>
      )}

      <section className="card delivery-section">
        <div className="delivery-section-head">
          <span className="label">Ready to deliver</span>
          {ready.length > 0 && (
            <label className="delivery-check">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={!canDeliver || busy} />
              Select all
            </label>
          )}
        </div>

        {ready.length === 0 ? (
          <div className="delivery-empty">Nothing waiting — shots appear here after Pending DI Approval.</div>
        ) : (
          <div className="delivery-table">
            <div className="delivery-row delivery-row-head">
              <span />
              <span />
              <span>Shot</span>
              <span>Task</span>
              <span>Full-res</span>
              <span>Sent to DI</span>
            </div>
            {ready.map(({ shot, tasks }) => (
              <label className="delivery-row" key={shot.id}>
                <input
                  type="checkbox"
                  checked={selected.has(shot.id)}
                  onChange={() => toggle(shot.id)}
                  disabled={!canDeliver || busy}
                />
                {shot.thumbnail ? <img className="delivery-thumb" src={shot.thumbnail} alt="" /> : <span className="delivery-thumb" />}
                <span className="mono">{shot.shotCode}</span>
                <span>
                  {tasks.map((t) => (
                    <span key={t.id} className="delivery-task">
                      {t.type} <span className="pill mono">{formatVersion(t.version)}</span>
                    </span>
                  ))}
                </span>
                <span className="delivery-fullres">
                  {tasks.map((t) => {
                    const fr = t.submission.fullRes;
                    return (
                      <span key={t.id}>
                        {isTracked(t)
                          ? "tracked only — no files"
                          : fr
                            ? formatFrames(fr) || fr.label
                            : "proxy only — add full-res by hand"}
                        {t.submission.problems?.length > 0 && (
                          <span className="pill pill-danger" title={t.submission.problems.join("\n")}>
                            sent with problems
                          </span>
                        )}
                      </span>
                    );
                  })}
                </span>
                <span>{fmtDate(tasks.map((t) => t.submission.at).sort().at(-1))}</span>
              </label>
            ))}
          </div>
        )}

        {canDeliver && ready.length > 0 && (
          <div className="delivery-actions">
            <label className="delivery-check">
              <input
                type="checkbox"
                checked={withSheet}
                onChange={(e) => patchProject(() => ({ deliverySheet: e.target.checked || undefined }))}
                disabled={busy}
              />
              Save a delivery sheet (.xlsx) in the folder
            </label>
            <div
              className={`btn btn-primary${busy || selectedRows.length === 0 ? " is-disabled" : ""}`}
              onClick={create}
            >
              {busy ? stage || "Working…" : `Create delivery (${selectedRows.length})`}
            </div>
          </div>
        )}
        {!canDeliver && <div className="delivery-empty">Only supervisors and producers can create deliveries.</div>}
      </section>

      <section className="card delivery-section">
        <span className="label">Deliveries</span>
        {deliveries.length === 0 ? (
          <div className="delivery-empty">None yet.</div>
        ) : (
          [...deliveries]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((d) => (
              <div className="delivery-past" key={d.id}>
                <div className="delivery-past-head">
                  <span className="mono delivery-past-name">{d.path}/</span>
                  <span className="delivery-past-meta">
                    {fmtDateTime(d.at)}
                    {d.by ? ` — ${d.by}` : ""} — {d.shots.length} shot{d.shots.length === 1 ? "" : "s"}
                    {d.shots.some((s) => s.bytes) ? `, ${formatBytes(d.shots.reduce((n, s) => n + (s.bytes ?? 0), 0))}` : ""}
                  </span>
                  <div className="btn btn-secondary" onClick={() => downloadSheet(d)}>
                    Delivery sheet
                  </div>
                </div>
                <div className="delivery-past-shots">
                  {d.shots.map((s) => (
                    <span key={s.shotCode} className="pill mono">
                      {s.shotCode} {s.tasks.map((t) => formatVersion(t.version)).join("/")}
                    </span>
                  ))}
                </div>
              </div>
            ))
        )}
      </section>
    </div>
  );
}
