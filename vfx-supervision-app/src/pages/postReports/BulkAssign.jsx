import { useMemo, useState } from "react";
import { POST_TASK_TYPES } from "../../data/postTasks.js";
import { withStatus } from "../../data/taskStatus.js";
import { getAssignees, hasAssignee } from "../../lib/taskAssignees.js";
import { artistDepartments } from "./ArtistDirectory.jsx";

// Adds one artist to every task of one type across the project, e.g. a
// supervisor onto every Compositing task. Existing assignees stay; tasks the
// artist is already on are skipped. Optionally adds that task (Assigned, to
// just this artist) to shots that don't have one. Undo takes back exactly
// what the last apply did, as long as the page hasn't been left.
export default function BulkAssign({ shots, artists, onUpdateShots, onClose }) {
  const [artistName, setArtistName] = useState("");
  const [taskType, setTaskType] = useState("Compositing");
  const [addMissing, setAddMissing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // { artistName, taskType, addedTo: [taskId], created: [taskId] }
  const [lastApply, setLastApply] = useState(null);
  const [message, setMessage] = useState("");

  const plan = useMemo(() => {
    if (!artistName) return null;
    const tasks = shots.flatMap((s) => s.tasks.filter((t) => t.type === taskType));
    const already = tasks.filter((t) => hasAssignee(t, artistName));
    const toAdd = tasks.filter((t) => !hasAssignee(t, artistName));
    const missing = addMissing ? shots.filter((s) => !s.tasks.some((t) => t.type === taskType)) : [];
    return { tasks, already, toAdd, missing };
  }, [shots, artistName, taskType, addMissing]);

  const artist = artists.find((a) => a.name === artistName);
  const notApproved = artist && !artistDepartments(artist).includes(taskType);
  const nothingToDo = plan && plan.toAdd.length === 0 && plan.missing.length === 0;

  const apply = () => {
    if (!plan || nothingToDo) return;
    const addIds = new Set(plan.toAdd.map((t) => t.id));
    const missingIds = new Set(plan.missing.map((s) => s.id));
    const created = [];
    onUpdateShots((prev) =>
      prev.map((shot) => {
        let tasks = shot.tasks.map((t) => {
          if (!addIds.has(t.id) || hasAssignee(t, artistName)) return t;
          // Fill an empty slot if there is one, otherwise add alongside.
          const names = getAssignees(t);
          return { ...t, assignees: [...names, artistName] };
        });
        if (missingIds.has(shot.id) && !tasks.some((t) => t.type === taskType)) {
          const task = withStatus(
            { id: crypto.randomUUID(), type: taskType, source: "inhouse", assignees: [artistName] },
            "assigned"
          );
          created.push(task.id);
          tasks = [...tasks, task];
        }
        return { ...shot, tasks };
      })
    );
    setLastApply({ artistName, taskType, addedTo: [...addIds], created });
    setConfirming(false);
    setMessage(
      `Added ${artistName} to ${plan.toAdd.length} ${taskType} task${plan.toAdd.length === 1 ? "" : "s"}` +
        (plan.missing.length ? ` and added ${taskType} to ${plan.missing.length} shot${plan.missing.length === 1 ? "" : "s"}.` : ".")
    );
  };

  const undo = () => {
    if (!lastApply) return;
    const added = new Set(lastApply.addedTo);
    const created = new Set(lastApply.created);
    const name = lastApply.artistName.trim().toLowerCase();
    onUpdateShots((prev) =>
      prev.map((shot) => ({
        ...shot,
        tasks: shot.tasks
          .filter((t) => !created.has(t.id))
          .map((t) =>
            added.has(t.id) ? { ...t, assignees: getAssignees(t).filter((a) => a.toLowerCase() !== name) } : t
          ),
      }))
    );
    setMessage(`Undone: ${lastApply.artistName} taken back off those ${lastApply.taskType} tasks.`);
    setLastApply(null);
  };

  return (
    <div className="card bulk-assign">
      <div className="bulk-assign-head">
        <span className="label">Bulk assign</span>
        <span className="btn btn-secondary bulk-assign-close" onClick={onClose}>
          Close
        </span>
      </div>
      <div className="bulk-assign-row">
        <label>
          <span className="label">Artist</span>
          <select
            className="report-edit-input"
            value={artistName}
            onChange={(e) => {
              setArtistName(e.target.value);
              setConfirming(false);
            }}
          >
            <option value="">Pick an artist…</option>
            {[...artists]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((a) => (
                <option value={a.name} key={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          <span className="label">Task</span>
          <select
            className="report-edit-input"
            value={taskType}
            onChange={(e) => {
              setTaskType(e.target.value);
              setConfirming(false);
            }}
          >
            {POST_TASK_TYPES.map((t) => (
              <option value={t} key={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="bulk-assign-check">
          <input
            type="checkbox"
            checked={addMissing}
            onChange={(e) => {
              setAddMissing(e.target.checked);
              setConfirming(false);
            }}
          />
          Also add a {taskType} task to shots that don't have one
        </label>
      </div>

      {plan && (
        <div className="bulk-assign-plan">
          <span>
            {plan.tasks.length} {taskType} task{plan.tasks.length === 1 ? "" : "s"} in this project ·{" "}
            <b>{plan.toAdd.length}</b> to add {artistName} to · {plan.already.length} already have them
            {addMissing && (
              <>
                {" "}
                · <b>{plan.missing.length}</b> shot{plan.missing.length === 1 ? "" : "s"} get a new {taskType} task
              </>
            )}
          </span>
          <span className="bulk-assign-sub">
            Other artists already on those tasks stay on them. Statuses and submissions aren't touched.
          </span>
          {notApproved && (
            <span className="bulk-assign-warn">
              {artistName} isn't approved for {taskType} in the Artists tab — they'll still be added.
            </span>
          )}
        </div>
      )}

      <div className="bulk-assign-actions">
        {!confirming ? (
          <span
            className={`btn btn-primary${!plan || nothingToDo ? " is-disabled" : ""}`}
            onClick={() => plan && !nothingToDo && setConfirming(true)}
          >
            {nothingToDo ? "Nothing to change" : "Apply…"}
          </span>
        ) : (
          <>
            <span className="bulk-assign-confirm">
              Add {artistName} to {plan.toAdd.length} task{plan.toAdd.length === 1 ? "" : "s"}
              {plan.missing.length ? ` and create ${plan.missing.length}` : ""}?
            </span>
            <span className="btn btn-primary" onClick={apply}>
              Yes, apply
            </span>
            <span className="btn btn-secondary" onClick={() => setConfirming(false)}>
              Cancel
            </span>
          </>
        )}
        {lastApply && (
          <span className="btn btn-secondary" onClick={undo}>
            Undo
          </span>
        )}
        {message && <span className="bulk-assign-message">{message}</span>}
      </div>
    </div>
  );
}
