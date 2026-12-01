// Naming + source lookup for the supervisor-made review renders:
//   HQ  — 4K-capped mp4:  03_review/<task>/<shot>_v003_vid_HQ_proxy.mp4
//   UHQ — full-res (6K/8K) JPEG stills, one folder per render:
//         03_review/<task>/<shot>_v003_vid_UHQ_f0042_proxy/            (single frame)
//         03_review/<task>/<shot>_v003_vid_UHQ_f0040-0050_proxy/       (range)
//         03_review/<task>/<shot>_v003_vid_UHQ_full_proxy/             (whole shot)
//         each holding <shot>_v003_UHQ_proxy.0042.jpg …
// Every name ends in _proxy (proxyName in fsAccess.js). Older renders
// (…_proxyHQ.mp4, …_proxyUHQ_*/ with …_UHQ.0042.jpg) still load: their names
// are stored on the task, and uhqFrameName falls back for their frames.
//
// Task fields (all keyed by version, so a new submission starts clean):
//   task.sourceFiles[version] = { kind: "vid" | "seq", names: [...] }  — recorded at upload
//   task.hqProxies[version]   = "<HQ file name>"
//   task.uhqRenders           = [{ id, version, folder, start, end, full, createdAt }]
//
// Frame numbers are 0-based internally (frame i of the 24fps proxy) and
// shown 1-based, same as the player.
import { formatVersion, getTaskVersionRenderFolder, isVersionFolderName, proxyName } from "./fsAccess.js";
import { isProxyableFrame } from "./ffmpeg.js";
import { groupSequenceFiles } from "./sequenceGrouping.js";

const pad4 = (frame) => String(frame + 1).padStart(4, "0");

// "vid" / "seq" from a normal proxy's file name; null for old unsuffixed ones.
export function proxyKind(reviewFile) {
  const match = reviewFile?.match(/_(vid|seq)_proxy\.mp4$/i);
  return match ? match[1].toLowerCase() : null;
}

export function hqProxyName(shotCode, version, kind) {
  return proxyName(`${shotCode}_${formatVersion(version)}_${kind ?? "vid"}_HQ`);
}

// Pre-suffix-rule HQ name — only used to clean up old files.
export function legacyHqProxyName(shotCode, version, kind) {
  return `${shotCode}_${formatVersion(version)}_${kind ?? "vid"}_proxyHQ.mp4`;
}

export function uhqFolderName(shotCode, version, kind, { start, end, full }) {
  const base = `${shotCode}_${formatVersion(version)}_${kind ?? "vid"}_UHQ`;
  const range = full ? "_full" : start === end ? `_f${pad4(start)}` : `_f${pad4(start)}-${pad4(end)}`;
  return proxyName(base + range, "");
}

// render: the task.uhqRenders entry, when reading one back — renders from
// before the suffix rule live in a …_proxyUHQ… folder with the old frame names.
export function uhqFrameName(shotCode, version, frame, render = null) {
  const base = `${shotCode}_${formatVersion(version)}_UHQ`;
  if (render?.folder?.includes("_proxyUHQ")) return `${base}.${pad4(frame)}.jpg`;
  return `${proxyName(base, "")}.${pad4(frame)}.jpg`;
}

export function uhqLabel(render) {
  if (render.full) return "Full range";
  return render.start === render.end ? `F ${pad4(render.start)}` : `F ${pad4(render.start)}–${pad4(render.end)}`;
}

const VIDEO_EXTS = new Set(["mp4", "mov", "mxf", "avi", "mkv", "m4v", "webm"]);
const isVideo = (file) => VIDEO_EXTS.has(file.name.split(".").pop().toLowerCase());

// Every file under dir (a sequence can sit in a subfolder when it was
// rendered straight there), a couple of levels deep. skipVersionFolders:
// for the loose files in render/ itself, without every version's folder.
async function listFiles(dir, depth = 2, { skipVersionFolders = false } = {}) {
  const files = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === "file") files.push(await handle.getFile());
    else if (depth > 0 && !(skipVersionFolders && isVersionFolderName(name))) {
      files.push(...(await listFiles(handle, depth - 1)));
    }
  }
  return files;
}

// The files a version was submitted as: its own render/v###/ folder, or —
// for versions submitted before version folders — whatever is loose in
// render/. { files, legacy }.
export async function listVersionRenderFiles(renderDir, version) {
  try {
    const versionDir = await getTaskVersionRenderFolder(renderDir, version, { create: false });
    return { files: await listFiles(versionDir), legacy: false };
  } catch (err) {
    if (err?.name !== "NotFoundError" && err?.name !== "TypeMismatchError") throw err;
  }
  return { files: await listFiles(renderDir, 2, { skipVersionFolders: true }), legacy: true };
}

// Finds the full-res render a task's current version was submitted as, in
// its render/v###/ folder (or loose in render/ for older submissions). Uses
// the names recorded at upload when there are any, else the newest video
// (vid) or the longest image sequence (seq). Returns { kind, label, file } |
// { kind, label, frames } or throws with a readable reason.
export async function findTaskSource(renderDir, task) {
  const { files: all } = await listVersionRenderFiles(renderDir, task.version);
  const recorded = task.sourceFiles?.[task.version];
  let kind = proxyKind(task.reviewFile) ?? recorded?.kind ?? null;

  if (recorded?.names?.length) {
    const wanted = new Set(recorded.names);
    const seen = new Set();
    const matches = all.filter((f) => wanted.has(f.name) && !seen.has(f.name) && seen.add(f.name));
    if (matches.length) {
      if (recorded.kind === "vid") return { kind: "vid", label: matches[0].name, file: matches[0] };
      return { kind: "seq", label: sequenceLabel(matches), frames: matches };
    }
  }

  const videos = all.filter(isVideo).sort((a, b) => b.lastModified - a.lastModified);
  const sequences = groupSequenceFiles(all.filter(isProxyableFrame))
    .filter((g) => g.kind === "sequence")
    .sort((a, b) => b.files.length - a.files.length);
  if (!kind) kind = videos.length ? "vid" : "seq";

  if (kind === "vid" && videos.length) return { kind: "vid", label: videos[0].name, file: videos[0] };
  if (kind === "seq" && sequences.length) {
    return { kind: "seq", label: sequenceLabel(sequences[0].files, sequences[0].name), frames: sequences[0].files };
  }
  throw new Error(
    kind === "vid"
      ? "No submitted video was found in this task's render folder."
      : "No submitted image sequence was found in this task's render folder."
  );
}

function sequenceLabel(frames, name) {
  return `${name ?? frames[0].name} (${frames.length} frames)`;
}

// The folder a UHQ render lives in, created on demand.
export async function uhqFolder(reviewDir, render, { create = false } = {}) {
  return reviewDir.getDirectoryHandle(render.folder, { create });
}
