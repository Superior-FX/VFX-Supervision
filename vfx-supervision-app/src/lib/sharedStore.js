import { SCOPED_DATA_BASES } from "./projects.js";
import { supabase } from "./supabase.js";
import { normalizeRecord } from "../data/postTasks.js";

// The team's shared data (supabase/migrations/003): projects, the artist
// roster and every project's shots/scenes/reports, one row per item in
// public.records. Pages keep using the same storage keys and array
// get/set they always did — useLocalStorageState hands shared keys to this
// store — so nothing upstream had to learn about the cloud.
//
// Everything is loaded once after sign-in (loadAll), so reads are
// synchronous, like localStorage was. Writes update the in-memory copy at
// once and are sent in the background: each changed item becomes an
// upsert, each removed item a delete. Other people's changes arrive over
// realtime.
//
// Writes to one item are sent one at a time and coalesced (only the newest
// waiting value goes next), so fast typing can't land out of order; while an
// item has writes in flight, realtime echoes for it are ignored so they
// can't drag an input back to an older value.
//
// A save only lands on the version of the item it was based on (the row's
// updated_at). If someone else changed it in between, the server copy is
// fetched and the two are merged field by field (and task by task): what
// this app changed wins, everything else keeps the other person's change.
// Without that, a tab whose copy had gone stale (missed live updates) could
// silently undo an artist's submit (066_100 v004, 2026-12-09).

const GLOBAL_KEYS = { "vfx-supe-projects": "projects", "vfx-supe-artists": "artists" };

// "vfx-supe-post-reports:<projectId>" -> { collection: "post-reports", projectId }
export function sharedKeyInfo(key) {
  if (GLOBAL_KEYS[key]) return { collection: GLOBAL_KEYS[key], projectId: "" };
  for (const base of SCOPED_DATA_BASES) {
    if (key.startsWith(`${base}:`)) {
      return { collection: base.slice("vfx-supe-".length), projectId: key.slice(base.length + 1) };
    }
  }
  return null;
}

const docKeyOf = (collection, projectId) => `${collection}|${projectId}`;
const rowKeyOf = (collection, projectId, id) => `${collection}|${projectId}|${id}`;

// docKey -> { rows: Map<id, { position, data, base }>, list: data[] in position order }
// base = { data, updatedAt }: the server's copy this app's copy derives from
// (null for an item not saved yet).
let docs = new Map();
const listeners = new Map(); // docKey -> Set<fn>
const anyListeners = new Set(); // called on every change, for views spanning projects
let version = 0;
const statusListeners = new Set();
let status = { loaded: false, error: "", saving: 0, reconnecting: false };
let channel = null;
// Bumped by reset(), so a load that was still running when the user signed
// out (or React re-ran the effect) can't install stale data afterwards.
let generation = 0;

const EMPTY = Object.freeze([]);

function doc(docKey) {
  let d = docs.get(docKey);
  if (!d) {
    d = { rows: new Map(), list: EMPTY };
    docs.set(docKey, d);
  }
  return d;
}

function rebuildList(d) {
  d.list = [...d.rows.values()].sort((a, b) => a.position - b.position).map((r) => r.data);
}

function notify(docKey) {
  version++;
  for (const fn of listeners.get(docKey) ?? []) fn();
  for (const fn of anyListeners) fn();
}

// For views that read many keys at once (the Dashboard overview): a number
// that changes whenever anything shared does.
export function subscribeAny(fn) {
  anyListeners.add(fn);
  return () => anyListeners.delete(fn);
}

export function getVersion() {
  return version;
}

function setStatus(patch) {
  status = { ...status, ...patch };
  for (const fn of statusListeners) fn();
}

export function getStatus() {
  return status;
}

export function subscribeStatus(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

export function subscribe(key, fn) {
  const info = sharedKeyInfo(key);
  const docKey = docKeyOf(info.collection, info.projectId);
  if (!listeners.has(docKey)) listeners.set(docKey, new Set());
  listeners.get(docKey).add(fn);
  return () => listeners.get(docKey).delete(fn);
}

// The current array for a shared key ([] if it has nothing yet). The same
// array comes back until something changes it.
export function read(key) {
  const info = sharedKeyInfo(key);
  return docs.get(docKeyOf(info.collection, info.projectId))?.list ?? EMPTY;
}

// ── Loading ──────────────────────────────────────────────────────────────

async function fetchAll() {
  const PAGE = 1000;
  const next = new Map();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("records")
      .select("collection, project_id, id, position, data, updated_at")
      .order("collection")
      .order("project_id")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const row of data) {
      const docKey = docKeyOf(row.collection, row.project_id);
      if (!next.has(docKey)) next.set(docKey, { rows: new Map(), list: EMPTY });
      next.get(docKey).rows.set(row.id, serverRow(row));
    }
    if (data.length < PAGE) break;
  }
  return next;
}

function serverRow(row) {
  const data = normalizeRecord(row.data);
  return { position: row.position, data, base: { data, updatedAt: row.updated_at } };
}

export async function loadAll() {
  const myGeneration = generation;
  const next = await fetchAll();
  if (myGeneration !== generation) return;
  for (const d of next.values()) rebuildList(d);
  docs = next;
  lastResyncAt = Date.now(); // a full load counts as a re-read
  startRealtime();
  setStatus({ loaded: true, error: "" });
  for (const docKey of listeners.keys()) notify(docKey);
}

// Re-reads everything, keeping items that have saves still going. Run when
// live updates dropped (laptop asleep, network blip) or the tab comes back
// after a while, so an out-of-date copy isn't shown (or edited) for long.
//
// A full re-read is the heaviest thing the app asks of the database, so it
// runs at most once a minute per tab: a request inside that minute is held
// and run once when the minute is up. (Re-reading every few seconds while the
// database was struggling is what kept it from recovering, 2026-12-09.)
const RESYNC_MIN_GAP_MS = 60_000;
let lastResyncAt = 0;
let resyncTimer = null;
export function resync() {
  if (!status.loaded) return;
  const wait = lastResyncAt + RESYNC_MIN_GAP_MS - Date.now();
  if (wait <= 0) {
    clearTimeout(resyncTimer);
    resyncTimer = null;
    runResync();
  } else if (!resyncTimer) {
    resyncTimer = setTimeout(() => {
      resyncTimer = null;
      runResync();
    }, wait);
  }
}

let resyncing = false;
async function runResync() {
  if (!status.loaded || resyncing) return;
  resyncing = true;
  lastResyncAt = Date.now();
  const myGeneration = generation;
  try {
    const next = await fetchAll();
    if (myGeneration !== generation) return;
    const docKeys = new Set([...docs.keys(), ...next.keys()]);
    for (const docKey of docKeys) {
      const d = doc(docKey);
      const fresh = next.get(docKey)?.rows ?? new Map();
      const [collection, projectId] = docKey.split("|");
      let changed = false;
      for (const [id, row] of fresh) {
        if (pending.has(rowKeyOf(collection, projectId, id))) continue;
        const old = d.rows.get(id);
        if (old && old.base?.updatedAt === row.base.updatedAt && old.position === row.position) continue;
        d.rows.set(id, row);
        changed = true;
      }
      for (const id of [...d.rows.keys()]) {
        if (fresh.has(id) || pending.has(rowKeyOf(collection, projectId, id)) || !d.rows.get(id).base) continue;
        d.rows.delete(id);
        changed = true;
      }
      if (changed) {
        rebuildList(d);
        notify(docKey);
      }
    }
  } catch (err) {
    console.error("Couldn't refresh the shared data:", err);
  } finally {
    resyncing = false;
  }
}

// Signing out (or in as someone else) starts from nothing.
export function reset() {
  generation++;
  if (channel) supabase.removeChannel(channel);
  channel = null;
  clearTimeout(resyncTimer);
  resyncTimer = null;
  lastResyncAt = 0;
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectDelay = RECONNECT_FIRST_MS;
  reconnectWhenVisible = false;
  missedUpdates = false;
  docs = new Map();
  pending.clear();
  queues.clear();
  for (const list of waiters.values()) for (const resolve of list) resolve({ ok: false, error: new Error("signed out") });
  waiters.clear();
  setStatus({ loaded: false, error: "", saving: 0, reconnecting: false });
}

// Live updates are a bonus on top of loadAll — if they can't start, the app
// still works (it just won't see others' changes until the next load).
// Each start gets its own channel name: removing a channel is async, and
// asking for one with the same name too soon hands back the old one, already
// subscribed, which refuses new listeners.
function startRealtime() {
  try {
    if (channel) supabase.removeChannel(channel);
    const ch = supabase
      .channel(`records-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "records" }, applyRemote);
    channel = ch;
    ch.subscribe((state) => {
      if (ch !== channel) return; // an old channel being torn down
      if (state === "SUBSCRIBED") {
        // Connected. If this is a reconnect, catch up on whatever was
        // missed meanwhile (resync is limited to once a minute).
        if (missedUpdates) resync();
        missedUpdates = false;
        reconnectDelay = RECONNECT_FIRST_MS;
      } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
        missedUpdates = true;
        scheduleReconnect();
      }
    });
  } catch (err) {
    console.error("Live updates couldn't start:", err);
    channel = null;
  }
}

// Reconnecting after a drop waits longer each time it fails (3 s, 6 s, 12 s
// … up to 2 min), so a struggling server isn't hit by every tab every few
// seconds. A tab in the background waits until it's looked at again.
const RECONNECT_FIRST_MS = 3_000;
const RECONNECT_MAX_MS = 120_000;
let reconnectDelay = RECONNECT_FIRST_MS;
let reconnectTimer = null;
let reconnectWhenVisible = false;
let missedUpdates = false;

function scheduleReconnect() {
  if (reconnectTimer) return; // one is already coming (errors arrive in pairs)
  const delay = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
  console.warn(`Live updates dropped — reconnecting in ${Math.round(delay / 1000)} s.`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!status.loaded) return;
    if (typeof document !== "undefined" && document.hidden) {
      reconnectWhenVisible = true;
      return;
    }
    startRealtime();
  }, delay);
}

// A tab that was in the background a while may have missed updates.
let hiddenAt = null;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    if (reconnectWhenVisible && status.loaded) {
      reconnectWhenVisible = false;
      startRealtime(); // resyncs once it's connected
    }
    if (hiddenAt != null && Date.now() - hiddenAt > 30_000) {
      hiddenAt = null;
      resync();
    }
  });
}

function applyRemote(payload) {
  const row = payload.eventType === "DELETE" ? payload.old : payload.new;
  if (!row?.collection) return;
  const rowKey = rowKeyOf(row.collection, row.project_id, row.id);
  if (pending.has(rowKey)) return;
  const docKey = docKeyOf(row.collection, row.project_id);
  const d = doc(docKey);
  if (payload.eventType === "DELETE") d.rows.delete(row.id);
  else d.rows.set(row.id, serverRow(row));
  rebuildList(d);
  notify(docKey);
}

// ── Writing ──────────────────────────────────────────────────────────────

// Replaces a shared key's array, the way localStorage.setItem used to —
// only items that actually changed are sent.
export function write(key, nextList) {
  const info = sharedKeyInfo(key);
  const docKey = docKeyOf(info.collection, info.projectId);
  const d = doc(docKey);
  const seen = new Set();
  let changed = false;

  nextList.forEach((item, position) => {
    const id = item?.id;
    if (id === undefined || id === null || id === "") {
      console.error(`Shared item without an id in ${key} — not saved:`, item);
      return;
    }
    const sid = String(id);
    if (seen.has(sid)) console.error(`Duplicate id ${sid} in ${key} — the later one wins.`);
    seen.add(sid);
    const existing = d.rows.get(sid);
    if (existing && existing.position === position && deepEqual(existing.data, item)) {
      return;
    }
    changed = true;
    d.rows.set(sid, { position, data: item, base: existing?.base ?? null });
    queueWrite(rowKeyOf(info.collection, info.projectId, sid), {
      op: "upsert",
      row: { collection: info.collection, project_id: info.projectId, id: sid, position, data: item },
    });
  });

  for (const id of [...d.rows.keys()]) {
    if (seen.has(id)) continue;
    changed = true;
    d.rows.delete(id);
    queueWrite(rowKeyOf(info.collection, info.projectId, id), {
      op: "delete",
      match: { collection: info.collection, project_id: info.projectId, id },
    });
  }

  if (!changed) return;
  rebuildList(d);
  notify(docKey);
}

// ── Merging a save with someone else's change ────────────────────────────

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Order-insensitive for object keys (the database reorders them), and a key
// set to undefined counts as missing (it isn't saved). Always compare shared
// data with this, never with JSON.stringify: the reordering makes unchanged
// data look changed, which once had every open tab re-saving the same shots
// nonstop until the database fell over (2026-12-09 and 12-11).
export function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (!isObj(a) || !isObj(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!deepEqual(a[k], b[k])) return false;
  return true;
}

const itemKey = (x) => (isObj(x) ? (x.id ?? (x.version != null ? `v${x.version}` : null)) : null);
const keyedList = (list) => Array.isArray(list) && list.every((x) => itemKey(x) != null);

// Three-way merge: `ours` and `theirs` both started from `base`.
export function merge3(base, ours, theirs) {
  if (deepEqual(ours, base)) return theirs;
  if (deepEqual(theirs, base) || deepEqual(ours, theirs)) return ours;
  if (isObj(ours) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    const out = {};
    for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
      const v = merge3(b[k], ours[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (keyedList(ours) && keyedList(theirs) && (base === undefined || keyedList(base))) {
    const b = new Map((base ?? []).map((x) => [itemKey(x), x]));
    const o = new Map(ours.map((x) => [itemKey(x), x]));
    const t = new Map(theirs.map((x) => [itemKey(x), x]));
    const ourOrderChanged = !deepEqual([...o.keys()], [...b.keys()].filter((k) => o.has(k)));
    const order = ourOrderChanged ? [...o.keys(), ...t.keys()] : [...t.keys(), ...o.keys()];
    const out = [];
    const done = new Set();
    for (const k of order) {
      if (done.has(k)) continue;
      done.add(k);
      if (o.has(k) && t.has(k)) out.push(merge3(b.get(k), o.get(k), t.get(k)));
      else if (o.has(k)) {
        // They deleted it: gone, unless we changed it.
        if (!b.has(k) || !deepEqual(o.get(k), b.get(k))) out.push(o.get(k));
      } else if (!b.has(k) || !deepEqual(t.get(k), b.get(k))) out.push(t.get(k));
    }
    return out;
  }
  return ours;
}

const pending = new Set(); // rowKeys with writes queued or in flight
const queues = new Map(); // rowKey -> { inflight, next, error }
const waiters = new Map(); // rowKey -> resolve fns waiting for the queue to drain

// Resolves once every save of one item has reached the cloud (or failed):
// { ok: true } or { ok: false, error }.
export function whenSaved(key, id) {
  const info = sharedKeyInfo(key);
  const rowKey = rowKeyOf(info.collection, info.projectId, String(id));
  if (!pending.has(rowKey)) return Promise.resolve({ ok: true });
  return new Promise((resolve) => {
    if (!waiters.has(rowKey)) waiters.set(rowKey, []);
    waiters.get(rowKey).push(resolve);
  });
}

// Reads one item straight from the cloud (null if it isn't there).
export async function fetchSaved(key, id) {
  const info = sharedKeyInfo(key);
  const { data, error } = await supabase
    .from("records")
    .select("data")
    .match({ collection: info.collection, project_id: info.projectId, id: String(id) })
    .maybeSingle();
  if (error) throw error;
  return data ? normalizeRecord(data.data) : null;
}

function queueWrite(rowKey, op) {
  let q = queues.get(rowKey);
  if (!q) {
    q = { inflight: false, next: null };
    queues.set(rowKey, q);
    pending.add(rowKey);
    setStatus({ saving: status.saving + 1 });
  }
  q.next = op;
  if (!q.inflight) flush(rowKey);
}

async function flush(rowKey) {
  const q = queues.get(rowKey);
  if (!q) return;
  if (!q.next) {
    queues.delete(rowKey);
    pending.delete(rowKey);
    setStatus({ saving: status.saving - 1 });
    const result = q.error ? { ok: false, error: q.error } : { ok: true };
    for (const resolve of waiters.get(rowKey) ?? []) resolve(result);
    waiters.delete(rowKey);
    return;
  }
  let op = q.next;
  q.next = null;
  q.inflight = true;
  let error;
  // A dropped connection ("Failed to fetch") or an overloaded server ("upstream
  // request timeout") means the save never landed, or its answer got lost: try again for a while instead of giving up. Resending is
  // safe — a save that did land shows up as a conflict and merges cleanly.
  for (let attempt = 0; ; attempt++) {
    error = undefined;
    try {
      ({ error } =
        op.op === "upsert" ? await saveRow(rowKey, op) : await supabase.from("records").delete().match(op.match));
    } catch (err) {
      error = err;
    }
    if (!error || !isTemporaryError(error) || attempt >= NETWORK_RETRIES.length) break;
    console.warn(`Save of ${rowKey} couldn't reach the cloud (${error.message ?? error}) — retrying.`);
    setStatus({ reconnecting: true });
    await waitForRetry(NETWORK_RETRIES[attempt]);
    // A newer change to the same item replaces the one we were retrying.
    if (q.next) {
      op = q.next;
      q.next = null;
    }
  }
  if (status.reconnecting && !error) setStatus({ reconnecting: false });
  q.inflight = false;
  q.error = error ?? null;
  if (error) {
    console.error("Couldn't save to the cloud:", error, op);
    if (isTemporaryError(error)) {
      setStatus({
        reconnecting: false,
        error: "Couldn't reach the cloud, so a change wasn't saved. Check your connection, then refresh the page.",
      });
      // Keep the change on screen: reloading the item would fail the same way.
    } else {
      setStatus({ error: `Couldn't save a change: ${error.message ?? error}` });
      // Put the item back the way the server has it.
      if (!q.next) await refetchRow(op.row ?? op.match);
    }
  }
  flush(rowKey);
}

// Seconds to wait between retries of a save that couldn't reach the cloud
// (about two and a half minutes in all).
const NETWORK_RETRIES = [1, 2, 4, 8, 15, 30, 30, 60];

// The connection dropped, or the server was too busy to answer: worth another
// try, unlike a save the database refused (e.g. no permission).
function isTemporaryError(err) {
  const msg = String(err?.message ?? err ?? "");
  return (
    err?.name === "TypeError" ||
    // Postgres: out of resources, shutting down/starting up, statement timeout.
    // PostgREST: can't reach the database, or no free connection.
    /^(53...|57P0.|57014|PGRST00[0-3])$/.test(err?.code ?? "") ||
    /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(msg) ||
    /upstream|timed? ?out|bad gateway|service unavailable|error code 5\d\d/i.test(msg)
  );
}

// Waits the given seconds, or less if the browser says it's back online.
function waitForRetry(seconds) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      if (typeof window !== "undefined") window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, seconds * 1000);
    if (typeof window !== "undefined") window.addEventListener("online", done);
  });
}

// Saves one item, only on top of the server copy it was based on; if the
// server copy moved on, merges and tries again.
//
// The baseline is carried in a local variable across attempts, and the
// item's entry is re-read after every await: write() replaces that entry
// whenever the page changes the item, so an entry captured before an await
// may no longer be the live one.
async function saveRow(rowKey, op) {
  const { collection, project_id, id } = op.row;
  const docKey = docKeyOf(collection, project_id);
  const d = doc(docKey);
  const setBase = (base) => {
    const cur = d.rows.get(id);
    if (cur) cur.base = base;
  };
  let row = op.row;
  let base = d.rows.get(id)?.base ?? null;
  for (let attempt = 0; ; attempt++) {
    // Past a few tries, save the merged copy outright: it already carries
    // the newest server changes, so this only loses an edit made in the
    // last split second, which beats failing the save.
    const unconditional = !base || attempt >= 5;
    let saved;
    if (unconditional) {
      const { data, error } = await supabase.from("records").upsert(row).select("data, updated_at").single();
      if (error) return { error };
      saved = data;
    } else {
      const { data, error } = await supabase
        .from("records")
        .update({ position: row.position, data: row.data })
        .match({ collection, project_id, id })
        .eq("updated_at", base.updatedAt)
        .select("data, updated_at");
      if (error) return { error };
      saved = data[0];
    }
    if (saved) {
      setBase({ data: normalizeRecord(saved.data), updatedAt: saved.updated_at });
      return {};
    }

    // Someone else saved this item since our copy was made: merge.
    const { data: server, error } = await supabase
      .from("records")
      .select("position, data, updated_at")
      .match({ collection, project_id, id })
      .maybeSingle();
    if (error) return { error };
    const cur = d.rows.get(id);
    if (!cur) return {}; // removed here meanwhile; the delete follows
    if (!server) {
      base = null; // deleted elsewhere: put ours back
      setBase(null);
      continue;
    }
    const theirs = normalizeRecord(server.data);
    const merged = merge3(base.data, row.data, theirs);
    const q = queues.get(rowKey);
    if (q?.next?.op === "upsert") {
      q.next = { ...q.next, row: { ...q.next.row, data: merge3(base.data, q.next.row.data, theirs) } };
      cur.data = q.next.row.data;
    } else {
      cur.data = merged;
    }
    console.warn(
      `Save of ${collection} ${id}: server copy moved (${base.updatedAt} -> ${server.updated_at}, data ${
        deepEqual(theirs, base.data) ? "unchanged" : "changed"
      }) — merged, attempt ${attempt + 1}.`
    );
    base = { data: theirs, updatedAt: server.updated_at };
    cur.base = base;
    row = { ...row, data: merged };
    rebuildList(d);
    notify(docKey);
  }
}

async function refetchRow({ collection, project_id, id }) {
  const { data, error } = await supabase
    .from("records")
    .select("position, data, updated_at")
    .match({ collection, project_id, id })
    .maybeSingle();
  // Couldn't read it: leave the item as shown rather than dropping it.
  if (error) return;
  const docKey = docKeyOf(collection, project_id);
  const d = doc(docKey);
  if (data) d.rows.set(id, serverRow(data));
  else d.rows.delete(id);
  rebuildList(d);
  notify(docKey);
}

export function clearError() {
  setStatus({ error: "" });
}

// ── Whole-project and whole-dataset operations ───────────────────────────

// Everything filed under one project (shots, scenes, reports).
export async function deleteProjectData(projectId) {
  for (const [docKey, d] of docs) {
    if (docKey.endsWith(`|${projectId}`)) {
      d.rows.clear();
      d.list = EMPTY;
      notify(docKey);
    }
  }
  const { error } = await supabase.from("records").delete().eq("project_id", projectId);
  if (error) setStatus({ error: `Couldn't delete the project's data: ${error.message}` });
}

// Full replace of the shared data with a backup/export-format object (see
// backup.js) — a restore, not a merge. Admin/supervisor only (RLS).
export async function replaceAll(data) {
  const rows = [];
  const add = (collection, projectId, list) =>
    (list ?? []).forEach((item, position) => {
      if (item?.id === undefined || item?.id === null || item?.id === "") return;
      rows.push({ collection, project_id: projectId, id: String(item.id), position, data: normalizeRecord(item) });
    });

  add("projects", "", data.projects);
  add("artists", "", data.artists);
  for (const [projectId, entry] of Object.entries(data.projectData ?? {})) {
    for (const base of SCOPED_DATA_BASES) add(base.slice("vfx-supe-".length), projectId, entry[base]);
  }

  // Every row has a non-empty collection, so this clears the table.
  const { error: delError } = await supabase.from("records").delete().neq("collection", "");
  if (delError) throw delError;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("records").insert(rows.slice(i, i + 500));
    if (error) throw error;
  }
  await loadAll();
  return rows.length;
}
