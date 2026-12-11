// Wraps the File System Access API so Post Reports can create the real
// on-disk folder tree described in references/vfx-shot-folder-structure.md.
// FileSystemDirectoryHandle isn't JSON-serializable, so it's persisted to
// IndexedDB separately from the rest of the app's localStorage state, one
// handle per project (keyed by project id).
import { taskFolderSlug } from "../data/postTasks.js";

const DB_NAME = "vfx-supe-fs";
const STORE_NAME = "handles";
// Pre-multi-project handle lived under this fixed key — kept only so a
// migration can pick it up and re-key it under a real project id.
const LEGACY_ROOT_HANDLE_KEY = "project-root";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveRootHandle(projectId, handle) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(handle, projectId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadRootHandle(projectId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(projectId);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

// One-time migration hook: copies the old single fixed-key handle over to a
// real project id. No-op if nothing was ever stored under the legacy key.
export async function migrateLegacyRootHandle(newProjectId) {
  const handle = await loadRootHandle(LEGACY_ROOT_HANDLE_KEY);
  if (handle) await saveRootHandle(newProjectId, handle);
  return handle;
}

export async function deleteRootHandle(projectId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(projectId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function isFsAccessSupported() {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

// The user picks a destination directory (e.g. a shows drive/folder) —
// nothing is created yet, just granted.
export async function pickDestinationFolder() {
  return window.showDirectoryPicker({ mode: "readwrite" });
}

// The actual project root is a subfolder created inside that destination,
// named after the show code, so shots never land loose in a shared folder.
export async function createProjectRootFolder(projectId, destinationHandle, folderName) {
  const rootHandle = await subdir(destinationHandle, folderName);
  await saveRootHandle(projectId, rootHandle);
  return rootHandle;
}

// Like createProjectRootFolder, but if the picked folder already IS the show
// folder (same name), it's used as-is instead of nesting GOTP/GOTP. Either
// way nothing existing is overwritten — getDirectoryHandle with create just
// opens a folder that's already there.
export async function createOrLinkProjectRootFolder(projectId, destinationHandle, folderName) {
  if (destinationHandle.name.toLowerCase() === folderName.toLowerCase()) {
    await saveRootHandle(projectId, destinationHandle);
    return destinationHandle;
  }
  return createProjectRootFolder(projectId, destinationHandle, folderName);
}

// Combined pick+create+save for call sites with no separate "create" step
// to defer to (e.g. granting a folder to an already-existing project).
export async function pickProjectRootFolder(projectId, folderName) {
  const destinationHandle = await pickDestinationFolder();
  return createProjectRootFolder(projectId, destinationHandle, folderName);
}

// Reconnects a project to folders that already exist on disk (after a
// browser-profile switch, a backup import, cleared site data…). Unlike
// pickProjectRootFolder this never creates anything: either the show folder
// itself or the folder containing it can be picked, and if neither holds a
// folder by that name it fails instead of starting an empty new one.
export async function reconnectProjectRootFolder(projectId, folderName) {
  const picked = await window.showDirectoryPicker({ mode: "readwrite" });
  let root = picked.name.toLowerCase() === folderName.toLowerCase() ? picked : null;
  if (!root) {
    try {
      root = await picked.getDirectoryHandle(folderName);
    } catch (err) {
      if (err?.name !== "NotFoundError" && err?.name !== "TypeMismatchError") throw err;
    }
  }
  if (!root) {
    throw new Error(
      `There's no "${folderName}" folder there — pick the ${folderName} folder itself, or the folder it's in.`
    );
  }
  await saveRootHandle(projectId, root);
  return root;
}

// A saved folder handle can go stale (e.g. Google Drive for Desktop
// remounted after a restart), and then the permission calls never settle —
// every folder action would hang on "Creating…" with no error. So they get
// a time limit, and the error says what fixes it.
export const FOLDER_TIMEOUT_MESSAGE =
  "The project folder isn't responding. On the Home page, reconnect the project folder (pick it again), then try again.";

export function withFolderTimeout(promise, ms = 20000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(FOLDER_TIMEOUT_MESSAGE), { name: "TimeoutError" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function ensurePermission(handle) {
  if (!handle) return false;
  const opts = { mode: "readwrite" };
  if ((await withFolderTimeout(handle.queryPermission(opts))) === "granted") return true;
  // Longer limit: this one may be waiting on the person to click Allow.
  return (await withFolderTimeout(handle.requestPermission(opts), 60000)) === "granted";
}

async function subdir(parent, name, create = true) {
  return parent.getDirectoryHandle(name, { create });
}

// One shared backup folder for the whole app (not per-project) — same
// handle store as project roots, just under a fixed key instead of a
// project id. Picked once; after that, export/import use the saved handle
// directly with no folder-picker dialog.
const BACKUP_FOLDER_KEY = "backup-folder";

export async function pickBackupFolder() {
  const handle = await pickDestinationFolder();
  await saveRootHandle(BACKUP_FOLDER_KEY, handle);
  return handle;
}

export async function loadBackupFolderHandle() {
  return loadRootHandle(BACKUP_FOLDER_KEY);
}

// Lists .json files directly inside a directory handle. Backup filenames
// are timestamped (vfx-supe-backup_2026-09-13T...), so a plain reverse
// alphabetical sort already puts the most recent export first.
export async function listJsonFiles(dirHandle) {
  const names = [];
  for await (const [name, handle] of dirHandle.entries()) {
    if (handle.kind === "file" && name.toLowerCase().endsWith(".json")) {
      names.push(name);
    }
  }
  return names.sort().reverse();
}

export async function readJsonFile(dirHandle, name) {
  const fileHandle = await dirHandle.getFileHandle(name);
  const file = await fileHandle.getFile();
  return JSON.parse(await file.text());
}

export async function writeJsonFile(dirHandle, name, data) {
  const fileHandle = await dirHandle.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(data, null, 2));
  await writable.close();
}

// Creates just SC[SCENE]/ under the project root — the group folder a scene
// gets as soon as it's created, before any of its shots exist.
export async function createSceneFolder(rootHandle, { scene }) {
  const sceneName = `SC${scene}`;
  await subdir(rootHandle, sceneName);
  return { path: sceneName };
}

// Creates (or reuses) the folder for one task type under a shot's
// 02_tasks/ — every task type gets a project/ (source files) and render/
// (submitted output) split. Compositing's project/ further splits into
// nuke/ and AE/, since comp work happens in either app; every other task
// type's project/ stays flat. Returns null (no-op) for a task type with no
// folder slug defined (see TASK_FOLDER_SLUGS).
export async function ensureTaskFolder(tasksDir, taskType) {
  const slug = taskFolderSlug(taskType);
  if (!slug) return null;
  const taskDir = await subdir(tasksDir, slug);
  const projectDir = await subdir(taskDir, "project");
  await subdir(taskDir, "render");
  if (taskType === "Compositing") {
    await subdir(projectDir, "nuke");
    await subdir(projectDir, "AE");
  }
  return taskDir;
}

// Builds SC[SCENE]/[SHOT]/ with its numbered subfolders, plus the per-shot
// metadata JSON, under rootHandle. The shot folder is named for just the
// shot code — SC[SCENE]/ already establishes the show/scene context, so
// repeating it on every shot folder underneath would be redundant.
//
// 02_tasks/ is created empty here — a task only gets its own subfolder
// once the shot is actually pushed (see addTaskFolder / pushAssignment in
// PostReports.jsx), not just because it was assigned.
export async function createShotFolders(rootHandle, { scene, shotCode, meta }) {
  const sceneName = `SC${scene}`;
  const shotName = shotCode;

  const sceneDir = await subdir(rootHandle, sceneName);
  const shotDir = await subdir(sceneDir, shotName);

  await subdir(shotDir, "00_plates");
  await subdir(shotDir, "01_reference");
  await subdir(shotDir, "02_tasks");
  await subdir(shotDir, "03_review");

  const fileHandle = await shotDir.getFileHandle(`${shotName}_shot.json`, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(meta, null, 2));
  await writable.close();

  return { path: `${sceneName}/${shotName}` };
}

// Adds one task type's folder to an already-existing shot — called when a
// new task is assigned to a shot whose folders were already created, so
// 02_tasks/ picks up new subfolders over the shot's life instead of only
// ever reflecting whatever tasks existed the moment folders were made.
// A no-op (not an error) if the shot's folders don't exist on disk yet.
export async function addTaskFolder(rootHandle, { scene, shotCode, taskType }) {
  const sceneName = `SC${scene}`;
  let shotDir;
  try {
    const sceneDir = await rootHandle.getDirectoryHandle(sceneName);
    shotDir = await sceneDir.getDirectoryHandle(shotCode);
  } catch {
    return null;
  }
  const tasksDir = await subdir(shotDir, "02_tasks");
  return ensureTaskFolder(tasksDir, taskType);
}

// Resolves the folder a task's submitted work should land in — every task
// type's render/ subfolder (not project/, which holds source files like
// nuke/AE scripts, not submitted output). Throws if the shot's folders
// don't exist on disk (caller should already be gating on that with
// foldersCreatedAt, but this is the authoritative check against the real
// filesystem).
export async function getTaskUploadFolder(rootHandle, { scene, shotCode, taskType }) {
  const sceneName = `SC${scene}`;
  const sceneDir = await rootHandle.getDirectoryHandle(sceneName);
  const shotDir = await sceneDir.getDirectoryHandle(shotCode);
  const tasksDir = await subdir(shotDir, "02_tasks");
  const taskDir = await ensureTaskFolder(tasksDir, taskType);
  if (!taskDir) return null;
  return subdir(taskDir, "render");
}

// Each submitted version's full-res work lives in its own folder,
// render/v003/, so a newer render can never overwrite an older version's
// frames. Anything sitting loose in render/ is from before this rule.
export const isVersionFolderName = (name) => /^v\d{3,}$/.test(name);

// create: false for read-only lookups — throws NotFoundError when the
// version has no folder (e.g. it was submitted before version folders).
export async function getTaskVersionRenderFolder(renderDir, version, { create = true } = {}) {
  return subdir(renderDir, formatVersion(version), create);
}

// Resolves the folder a task's review proxy should land in —
// 03_review/<slug>/, alongside (but separate from) 02_tasks/<slug>/render/,
// so dailies review never mixes proxies in with submitted source output.
// Same null-for-unknown-type and throw-if-shot-missing behavior as
// getTaskUploadFolder.
// create: false for anything that only reads (playback, version lists) — a
// folder that isn't there may just not have synced from Google Drive yet,
// and creating an empty one locally can leave Drive with two copies. Those
// lookups throw NotFoundError instead.
export async function getTaskReviewFolder(rootHandle, { scene, shotCode, taskType }, { create = true } = {}) {
  const sceneName = `SC${scene}`;
  const sceneDir = await rootHandle.getDirectoryHandle(sceneName);
  const shotDir = await sceneDir.getDirectoryHandle(shotCode);
  const slug = taskFolderSlug(taskType);
  if (!slug) return null;
  const reviewDir = await subdir(shotDir, "03_review", create);
  return subdir(reviewDir, slug, create);
}

// Reads back a single file from a directory handle as a real File — used to
// pull a review proxy off disk for playback (an object URL is then made
// from the result).
export async function readFileFrom(dirHandle, name) {
  const fileHandle = await dirHandle.getFileHandle(name);
  return fileHandle.getFile();
}

// Versions live only on review proxies, never on render/ itself: a task's
// proxies in 03_review/<slug>/ are named
// <shot>[_iNNN]_vNNN[_vid|_seq]_proxy.mp4 (iNNN is the artist's internal
// version, see versionLabel.js; older proxies don't have it).
// Anything else there (e.g. proxies from before versioning) is ignored.
const PROXY_VERSION_RE = /^(?:i\d{3,}_)?v(\d{3,})(?:_vid|_seq)?_proxy\.mp4$/i;

// THE naming rule for anything the app generates as a proxy (review mp4s,
// plate proxies, HQ/UHQ renders and their folders): the name always ends in
// "_proxy", right before the extension or frame number. Build every proxy
// name through here so nothing new can skip the suffix.
export const PROXY_SUFFIX = "_proxy";

export function proxyName(base, ext = ".mp4") {
  return `${base}${PROXY_SUFFIX}${ext}`;
}

export function formatVersion(n) {
  return `v${String(n).padStart(3, "0")}`;
}

// Highest proxy version for this shot in reviewDir, or 0 if none yet.
export async function latestProxyVersionIn(reviewDir, shotCode) {
  const prefix = `${shotCode}_`;
  let latest = 0;
  for await (const [name, handle] of reviewDir.entries()) {
    if (handle.kind !== "file" || !name.startsWith(prefix)) continue;
    const match = name.slice(prefix.length).match(PROXY_VERSION_RE);
    if (match) latest = Math.max(latest, Number(match[1]));
  }
  return latest;
}

// Every version that has a proxy on disk for this shot in reviewDir, oldest
// first, as [{ version, name }]. If a version has both a _vid and a _seq
// proxy, the most recently written one wins (the one its submission used).
export async function listProxyVersions(reviewDir, shotCode) {
  const prefix = `${shotCode}_`;
  const best = new Map(); // version -> { name, modified }
  for await (const [name, handle] of reviewDir.entries()) {
    if (handle.kind !== "file" || !name.startsWith(prefix)) continue;
    const match = name.slice(prefix.length).match(PROXY_VERSION_RE);
    if (!match) continue;
    const version = Number(match[1]);
    const modified = (await handle.getFile()).lastModified;
    const prev = best.get(version);
    if (!prev || modified > prev.modified) best.set(version, { name, modified });
  }
  return [...best.entries()].sort((a, b) => a[0] - b[0]).map(([version, { name }]) => ({ version, name }));
}

// Every proxy of one version, whatever internal number or kind is in its name.
export async function proxyNamesOfVersion(reviewDir, shotCode, version) {
  const prefix = `${shotCode}_`;
  const names = [];
  for await (const [name, handle] of reviewDir.entries()) {
    if (handle.kind !== "file" || !name.startsWith(prefix)) continue;
    const match = name.slice(prefix.length).match(PROXY_VERSION_RE);
    if (match && Number(match[1]) === version) names.push(name);
  }
  return names;
}

// A shot's plate lives in 00_plates/ (the source) with its review proxy in
// 03_review/plate/ — next to the task review folders, but not one of them.
export function plateProxyName(shotCode) {
  return proxyName(`${shotCode}_plate`);
}

// create: false for read-only lookups — see getTaskReviewFolder.
export async function getPlateFolders(rootHandle, { scene, shotCode }, { create = true } = {}) {
  const sceneDir = await rootHandle.getDirectoryHandle(`SC${scene}`);
  const shotDir = await sceneDir.getDirectoryHandle(shotCode);
  const platesDir = await subdir(shotDir, "00_plates", create);
  const reviewDir = await subdir(await subdir(shotDir, "03_review", create), "plate", create);
  return { platesDir, reviewDir };
}

// Delivery staging, at the project root next to the scene folders:
//   submissions/<shot>/full_res/   the version's full-res frames, copied
//                                  from render/v###/ and renamed (delivery.js)
//   submissions/<shot>/proxy/      the approved review proxy
//   submissions/<shot>/zzz_superseded/<stamp>/  whatever an earlier send
//                                  left there, moved aside, never deleted
export const SUBMISSIONS_FOLDER = "submissions";

export async function getSubmissionFolders(rootHandle, shotCode) {
  const shotDir = await subdir(await subdir(rootHandle, SUBMISSIONS_FOLDER), shotCode);
  const fullResDir = await subdir(shotDir, "full_res");
  const proxyDir = await subdir(shotDir, "proxy");
  return { shotDir, fullResDir, proxyDir, path: `${SUBMISSIONS_FOLDER}/${shotCode}` };
}

export async function fileExists(dir, name) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (err) {
    if (err?.name === "NotFoundError" || err?.name === "TypeMismatchError") return false;
    throw err;
  }
}

// Copies one real File (e.g. from an <input>/showOpenFilePicker result)
// into destDir under the given name. Written in chunks so a multi-GB video
// never has to sit in memory whole, and so onProgress (bytesWritten,
// totalBytes) can drive a progress bar.
const COPY_CHUNK_BYTES = 16 * 1024 * 1024;

export async function copyFileInto(destDir, name, file, { onProgress } = {}) {
  const destFile = await destDir.getFileHandle(name, { create: true });
  const writable = await destFile.createWritable();
  try {
    for (let offset = 0; offset < file.size; offset += COPY_CHUNK_BYTES) {
      await writable.write(file.slice(offset, offset + COPY_CHUNK_BYTES));
      onProgress?.(Math.min(offset + COPY_CHUNK_BYTES, file.size), file.size);
    }
    await writable.close();
  } catch (err) {
    await writable.abort().catch(() => {});
    throw err;
  }
}

// Opens a single-file picker for a video, no destination side effects —
// the caller copies its returned File wherever it needs to. startInDir, if
// given, opens the dialog at that folder (the resolved task destination)
// so it's visibly obvious which task/shot an upload is headed for.
//
// Pass a pickerId instead (and no startInDir) to have the browser reopen
// wherever that picker was last used — a startIn handle would override it.
export async function pickVideoFile(startInDir, { pickerId } = {}) {
  const [handle] = await window.showOpenFilePicker({
    excludeAcceptAllOption: false,
    multiple: false,
    types: [{ description: "Video", accept: { "video/*": [".mov", ".mp4", ".mxf", ".avi"] } }],
    ...(startInDir ? { startIn: startInDir } : {}),
    ...(pickerId ? { id: pickerId } : {}),
  });
  // The handle comes back too so the caller can tell whether the video
  // already lives inside the destination folder.
  return { file: await handle.getFile(), handle };
}

// Opens a folder picker for an image sequence's source folder — read-only,
// since nothing is written back into it. Same startInDir / pickerId hints as above.
export async function pickSequenceFolder(startInDir, { pickerId } = {}) {
  return window.showDirectoryPicker({
    mode: "read",
    ...(startInDir ? { startIn: startInDir } : {}),
    ...(pickerId ? { id: pickerId } : {}),
  });
}

// Picker ids for source footage, so plate import and Footage Ingest both
// reopen wherever footage was last picked from (the browser remembers the
// folder per id, across reloads).
export const FOOTAGE_PICKER_ID = "plate-footage";
export const FOOTAGE_FOLDER_PICKER_ID = "plate-footage-folder";

// Every file directly inside a picked folder, as real File objects — no
// recursion into subfolders, a sequence is a flat folder of frames.
export async function readFolderFiles(dirHandle) {
  const files = [];
  for await (const [name, handle] of dirHandle.entries()) {
    if (handle.kind === "file") files.push(await handle.getFile());
  }
  return files;
}

// Copies every entry of sourceDir directly into an existing destDir (no
// wrapping folder of its own) — the shared recursion step behind both
// copyDirRecursive (which wraps the copy in a new named folder) and the
// legacy-folder migration below (which merges straight into one that
// already exists).
async function mergeDirInto(sourceDir, destDir) {
  for await (const [childName, handle] of sourceDir.entries()) {
    if (handle.kind === "directory") {
      await copyDirRecursive(handle, destDir, childName);
    } else {
      const file = await handle.getFile();
      const destFile = await destDir.getFileHandle(childName, { create: true });
      const writable = await destFile.createWritable();
      await writable.write(await file.arrayBuffer());
      await writable.close();
    }
  }
}

// Recursively copies every entry of sourceDir into a new-or-existing
// directory of the given name under destParentDir. Plain copy via the
// standard handle APIs (entries/getFileHandle/getDirectoryHandle) rather
// than a native move/rename — that API isn't reliably available across
// browsers yet, so this stays portable at the cost of an extra read pass.
async function copyDirRecursive(sourceDir, destParentDir, name) {
  const destDir = await destParentDir.getDirectoryHandle(name, { create: true });
  await mergeDirInto(sourceDir, destDir);
  return destDir;
}

// "zzz_" keeps this folder sorted to the bottom of a scene's folder listing
// (after any shot code, whether it starts with a digit or a letter) in both
// plain alphabetical and natural-sort file browsers.
const DELETED_FOLDER_NAME = "zzz_DELETED";
// The unprefixed name this folder used to get, before the "zzz_" prefix was
// added — migrated into the new name below so a scene never ends up with
// two separate "already deleted" folders side by side.
const LEGACY_DELETED_FOLDER_NAME = "DELETED";

// Moves a shot's folder into SC[SCENE]/zzz_DELETED/[SHOT]/ instead of
// removing it outright, so nothing an artist already dropped in there is
// lost. zzz_DELETED/ is created lazily — the first shot deleted in a scene
// makes it, every deletion after that just lands inside the existing one.
// A no-op (not an error) if the scene or shot folder was never created on
// disk in the first place.
export async function moveShotFolderToDeleted(rootHandle, { scene, shotCode }) {
  const sceneName = `SC${scene}`;
  let sceneDir;
  try {
    sceneDir = await rootHandle.getDirectoryHandle(sceneName);
  } catch {
    return { moved: false };
  }

  let shotDir;
  try {
    shotDir = await sceneDir.getDirectoryHandle(shotCode);
  } catch {
    return { moved: false };
  }

  const deletedDir = await sceneDir.getDirectoryHandle(DELETED_FOLDER_NAME, { create: true });

  try {
    const legacyDir = await sceneDir.getDirectoryHandle(LEGACY_DELETED_FOLDER_NAME);
    await mergeDirInto(legacyDir, deletedDir);
    await sceneDir.removeEntry(LEGACY_DELETED_FOLDER_NAME, { recursive: true });
  } catch {
    // No legacy DELETED/ folder in this scene — nothing to migrate.
  }

  await copyDirRecursive(shotDir, deletedDir, shotCode);
  await sceneDir.removeEntry(shotCode, { recursive: true });
  return { moved: true };
}

// Same "zzz_" sort-to-bottom idea, one level up — a scene isn't nested
// inside another scene, so its deleted folder sits at the project root
// instead of inside itself.
const DELETED_SCENES_FOLDER_NAME = "zzz_DELETED_SCENES";

// Moves an entire scene's folder (every shot inside it, untouched) into
// [SHOW]/zzz_DELETED_SCENES/SC[SCENE]/ instead of removing it outright.
// Created lazily — the first scene deleted in the project makes it, every
// deletion after that just lands inside the existing one. A no-op (not an
// error) if the scene folder was never created on disk in the first place.
export async function moveSceneFolderToDeleted(rootHandle, { scene }) {
  const sceneName = `SC${scene}`;
  let sceneDir;
  try {
    sceneDir = await rootHandle.getDirectoryHandle(sceneName);
  } catch {
    return { moved: false };
  }

  const deletedDir = await subdir(rootHandle, DELETED_SCENES_FOLDER_NAME);
  await copyDirRecursive(sceneDir, deletedDir, sceneName);
  await rootHandle.removeEntry(sceneName, { recursive: true });
  return { moved: true };
}

// Renames SC[OLD]/ to SC[NEW]/ (every shot inside it, untouched) — via
// copy+remove, same as the moves above, since the File System Access API has
// no native directory rename. A no-op (not an error) if the old scene folder
// was never created on disk in the first place, or if the numbers are the
// same. Caller is responsible for checking SC[NEW] doesn't already belong to
// a different tracked scene first — this will happily merge into an existing
// folder of that name (getDirectoryHandle's create:true semantics) rather
// than refuse.
export async function renameSceneFolder(rootHandle, { oldScene, newScene }) {
  const oldName = `SC${oldScene}`;
  const newName = `SC${newScene}`;
  if (oldName === newName) return { renamed: false };

  let oldDir;
  try {
    oldDir = await rootHandle.getDirectoryHandle(oldName);
  } catch {
    return { renamed: false };
  }

  await copyDirRecursive(oldDir, rootHandle, newName);
  await rootHandle.removeEntry(oldName, { recursive: true });
  return { renamed: true };
}
