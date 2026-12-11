// Delivery: what Pending DI Approval puts in submissions/<shot>/.
//
//   planDelivery()   pure — which files go, what they're renamed to, and
//                    what's wrong with them (the completeness check)
//   createDelivery() the Delivery page: moves the picked shots out of
//                    submissions/<shot>/ into deliveries/<date>/<shot>/
//   sendSubmission() does it on disk: moves anything an earlier send left
//                    aside into zzz_superseded/<stamp>/, copies the full-res
//                    files into full_res/ and the review proxy into proxy/
//
// Naming (user's call, 2026-12-01): the main render becomes
// <shot>_v003.1001.exr (frame numbers and their padding kept) or
// <shot>_v003.mov; anything else submitted alongside it keeps its own name
// behind the same prefix, <shot>_v003_<name>.
import { copyFileInto, formatVersion, getSubmissionFolders, SUBMISSIONS_FOLDER } from "./fsAccess.js";

const VIDEO_EXTS = new Set([".mov", ".mp4", ".mxf", ".avi", ".mkv", ".m4v", ".webm"]);

function extOf(name) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
}

// "SH010_comp.1001.exr" → { prefix: "SH010_comp", digits: "1001", ext: ".exr" }.
// Same rule as sequenceGrouping.js: a trailing run of 2+ digits, optionally
// after "_" or ".". null for anything without one.
function splitFrame(name) {
  const ext = extOf(name);
  if (!ext) return null;
  const match = name.slice(0, -ext.length).match(/^(.*?)[._]?(\d{2,})$/);
  return match ? { prefix: match[1], digits: match[2], ext } : null;
}

// Missing frame numbers between first and last, as ranges: [[1004, 1006], [1050, 1050]].
function frameGaps(numbers) {
  const gaps = [];
  for (let i = 1; i < numbers.length; i++) {
    if (numbers[i] > numbers[i - 1] + 1) gaps.push([numbers[i - 1] + 1, numbers[i] - 1]);
  }
  return gaps;
}

const rangeText = ([a, b]) => (a === b ? `${a}` : `${a}–${b}`);
const safe = (text) => text.replace(/[^\w.-]+/g, "_").replace(/^[_.]+|[_.]+$/g, "") || "render";

// files: File-likes ({ name, size }). Returns
//   { items: [{ file, name }], main, problems: [string], summary }
// main: { kind: "seq" | "vid" | "file", label }. summary feeds the delivery
// sheet: { kind, frameCount, firstFrame, lastFrame, fileCount, bytes, ext }.
export function planDelivery(shotCode, version, files) {
  const prefix = `${shotCode}_${formatVersion(version)}`;
  const problems = [];
  if (files.length === 0) {
    return { items: [], main: null, problems: ["No full-res files were found for this version."], summary: null };
  }

  // Group into sequences (2+ frames sharing a prefix + extension) and singles.
  const groups = new Map();
  for (const file of files) {
    const split = splitFrame(file.name);
    const key = split ? `${split.prefix}\0${split.ext}` : `\0single\0${file.name}`;
    if (!groups.has(key)) groups.set(key, { split, frames: [] });
    groups.get(key).frames.push({ file, split });
  }
  const sequences = [];
  const singles = [];
  for (const g of groups.values()) {
    if (g.split && g.frames.length > 1) {
      g.frames.sort((a, b) => Number(a.split.digits) - Number(b.split.digits));
      sequences.push(g);
    } else singles.push(...g.frames.map((f) => f.file));
  }
  sequences.sort((a, b) => b.frames.length - a.frames.length);
  singles.sort((a, b) => b.size - a.size);

  const mainSeq = sequences[0] ?? null;
  const mainSingle = mainSeq ? null : singles.find((f) => VIDEO_EXTS.has(extOf(f.name).toLowerCase())) ?? singles[0];

  const items = [];
  const used = new Set();
  const add = (file, name) => {
    let final = name;
    for (let n = 2; used.has(final.toLowerCase()); n++) final = name.replace(/(\.[^.]*)?$/, `_${n}$1`);
    used.add(final.toLowerCase());
    items.push({ file, name: final });
  };

  for (const seq of sequences) {
    const base = seq === mainSeq ? prefix : `${prefix}_${safe(seq.split.prefix || "sequence")}`;
    for (const { file, split } of seq.frames) add(file, `${base}.${split.digits}${split.ext}`);

    const label = seq === mainSeq ? "Main sequence" : `${seq.split.prefix || "sequence"}${seq.split.ext}`;
    const numbers = seq.frames.map((f) => Number(f.split.digits));
    const gaps = frameGaps(numbers);
    if (gaps.length) {
      const missing = gaps.reduce((n, [a, b]) => n + b - a + 1, 0);
      const shown = gaps.slice(0, 5).map(rangeText).join(", ") + (gaps.length > 5 ? ", …" : "");
      problems.push(`${label}: ${missing} frame${missing === 1 ? "" : "s"} missing (${shown}).`);
    }
    const dupes = numbers.filter((n, i) => i > 0 && n === numbers[i - 1]);
    if (dupes.length) problems.push(`${label}: frame ${dupes[0]} is there twice under different padding.`);
    const empty = seq.frames.filter((f) => f.file.size === 0).map((f) => Number(f.split.digits));
    if (empty.length) {
      const shown = empty.slice(0, 5).join(", ") + (empty.length > 5 ? ", …" : "");
      problems.push(`${label}: ${empty.length} empty (0-byte) frame${empty.length === 1 ? "" : "s"} (${shown}).`);
    }
  }
  for (const file of singles) {
    add(file, file === mainSingle ? `${prefix}${extOf(file.name)}` : `${prefix}_${safe(file.name)}`);
    if (file.size === 0) problems.push(`${file.name} is empty (0 bytes).`);
  }

  const bytes = files.reduce((n, f) => n + (f.size ?? 0), 0);
  let main;
  let summary;
  if (mainSeq) {
    const first = mainSeq.frames[0].split.digits;
    const last = mainSeq.frames.at(-1).split.digits;
    main = { kind: "seq", label: `${prefix}.[${first}-${last}]${mainSeq.split.ext} (${mainSeq.frames.length} frames)` };
    summary = {
      kind: "seq",
      frameCount: mainSeq.frames.length,
      firstFrame: Number(first),
      lastFrame: Number(last),
      ext: mainSeq.split.ext.slice(1).toLowerCase(),
    };
  } else {
    const isVid = VIDEO_EXTS.has(extOf(mainSingle.name).toLowerCase());
    main = { kind: isVid ? "vid" : "file", label: `${prefix}${extOf(mainSingle.name)}` };
    summary = { kind: main.kind, ext: extOf(mainSingle.name).slice(1).toLowerCase() };
  }
  return { items, main, problems, summary: { ...summary, fileCount: files.length, bytes } };
}

// Moves everything in dir into destDir (made only if there's something to
// move), then empties dir. Chunked copy + remove — there's no reliable
// native move for local folders yet (see copyDirRecursive in fsAccess.js).
// onFile(file) is called after each file lands.
async function moveContents(dir, makeDest, onFile) {
  const entries = [];
  for await (const entry of dir.entries()) entries.push(entry);
  if (entries.length === 0) return 0;
  const dest = await makeDest();
  for (const [name, handle] of entries) {
    if (handle.kind === "directory") {
      await moveContents(handle, () => dest.getDirectoryHandle(name, { create: true }), onFile);
      await dir.removeEntry(name, { recursive: true });
    } else {
      const file = await handle.getFile();
      await copyFileInto(dest, name, file);
      await dir.removeEntry(name);
      onFile?.(file);
    }
  }
  return entries.length;
}

const stampNow = () => new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "");

// Moves whatever is in submissions/<shot>/{full_res,proxy}/ to
// zzz_superseded/<stamp>/ there. Returns that path, or null if it was empty.
export async function setAsideSubmission(rootHandle, shotCode) {
  const { shotDir, fullResDir, proxyDir, path } = await getSubmissionFolders(rootHandle, shotCode);
  const stamp = stampNow();
  let stampDir;
  const stampFolder = async () =>
    (stampDir ??= await (await shotDir.getDirectoryHandle("zzz_superseded", { create: true })).getDirectoryHandle(
      stamp,
      { create: true }
    ));
  const moved =
    (await moveContents(fullResDir, async () => (await stampFolder()).getDirectoryHandle("full_res", { create: true }))) +
    (await moveContents(proxyDir, async () => (await stampFolder()).getDirectoryHandle("proxy", { create: true })));
  return moved ? `${path}/zzz_superseded/${stamp}` : null;
}

// plan: from planDelivery (null/empty = no full-res to send: only the proxy
// is added, and whatever is already in full_res/ — e.g. frames put there
// by hand — is left exactly as it is). proxy: { name, file } | null.
// onProgress(stage, fraction). Returns { path, fullResCount, superseded }.
export async function sendSubmission(rootHandle, shotCode, { plan, proxy, onProgress }) {
  const { fullResDir, proxyDir, path } = await getSubmissionFolders(rootHandle, shotCode);
  const items = plan?.items ?? [];

  let superseded = null;
  if (items.length) {
    onProgress?.("Moving the earlier submission aside…", null);
    superseded = await setAsideSubmission(rootHandle, shotCode);
  }

  const total = items.reduce((n, i) => n + i.file.size, 0) || 1;
  let done = 0;
  for (let i = 0; i < items.length; i++) {
    const { file, name } = items[i];
    const stage = `Copying full-res ${i + 1}/${items.length}…`;
    await copyFileInto(fullResDir, name, file, {
      onProgress: (written) => onProgress?.(stage, (done + written) / total),
    });
    done += file.size;
  }
  if (proxy) {
    onProgress?.("Copying the proxy…", null);
    await copyFileInto(proxyDir, proxy.name, proxy.file);
  }
  return { path, fullResCount: items.length, superseded };
}

// ── Deliveries ───────────────────────────────────────────────────────────
// A delivery is the shots sent out together: deliveries/<name>/<shot>/
// {full_res,proxy}/, moved (not copied) out of submissions/<shot>/, so what
// is left in submissions/ is always "sent to DI, not delivered yet".
// zzz_superseded/ stays behind in submissions/<shot>/.
export const DELIVERIES_FOLDER = "deliveries";

export const isoDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// "2026-12-03", or "2026-12-03_02" when that day already has one (on disk
// or in the app's records).
export async function nextDeliveryName(rootHandle, takenNames = [], day = isoDay()) {
  const taken = new Set(takenNames);
  try {
    const dir = await rootHandle.getDirectoryHandle(DELIVERIES_FOLDER);
    for await (const [name] of dir.entries()) taken.add(name);
  } catch (err) {
    if (err?.name !== "NotFoundError") throw err;
  }
  if (!taken.has(day)) return day;
  for (let n = 2; ; n++) {
    const name = `${day}_${String(n).padStart(2, "0")}`;
    if (!taken.has(name)) return name;
  }
}

async function listDirFiles(dir) {
  const files = [];
  for await (const [, handle] of dir.entries()) {
    if (handle.kind === "file") files.push(await handle.getFile());
    else files.push(...(await listDirFiles(handle)));
  }
  return files;
}

// shots: [{ shotCode, version, tracked }]. tracked: marked Pending DI without
// copying anything, so there are no files to move — it's only recorded.
// Moves each shot in turn and stops at the first failure. Returns { name, path, done: [{ shotCode, fileCount, bytes,
// summary }], error } — done lists only the shots that really moved, so the
// caller records exactly those even when a later one failed.
export async function createDelivery(rootHandle, name, shots, { onProgress } = {}) {
  const path = `${DELIVERIES_FOLDER}/${name}`;
  const deliveriesDir = await rootHandle.getDirectoryHandle(DELIVERIES_FOLDER, { create: true });
  const deliveryDir = await deliveriesDir.getDirectoryHandle(name, { create: true });
  const done = [];
  for (const [i, { shotCode, version, tracked }] of shots.entries()) {
    if (tracked) {
      done.push({ shotCode, fileCount: 0, bytes: 0, summary: null });
      continue;
    }
    try {
      const stage = `${shotCode} (${i + 1}/${shots.length})`;
      onProgress?.(`Moving ${stage}…`);
      const shotDir = await (await rootHandle.getDirectoryHandle(SUBMISSIONS_FOLDER)).getDirectoryHandle(shotCode);
      const fullResDir = await shotDir.getDirectoryHandle("full_res", { create: true });
      const proxyDir = await shotDir.getDirectoryHandle("proxy", { create: true });
      const fullResFiles = await listDirFiles(fullResDir);
      const total = fullResFiles.length;
      let moved = 0;
      const destShot = () => deliveryDir.getDirectoryHandle(shotCode, { create: true });
      await moveContents(
        fullResDir,
        async () => (await destShot()).getDirectoryHandle("full_res", { create: true }),
        () => onProgress?.(`Moving ${stage}: ${++moved}/${total} full-res files…`)
      );
      await moveContents(proxyDir, async () => (await destShot()).getDirectoryHandle("proxy", { create: true }));
      const plan = total ? planDelivery(shotCode, version ?? 0, fullResFiles) : null;
      done.push({
        shotCode,
        fileCount: total,
        bytes: fullResFiles.reduce((n, f) => n + f.size, 0),
        summary: plan?.summary ?? null,
      });
    } catch (err) {
      const reason = err?.name === "NotFoundError" ? "its submissions folder isn't there" : err?.message ?? String(err);
      return { name, path, done, error: `${shotCode}: ${reason}` };
    }
  }
  return { name, path, done, error: null };
}

export function formatFrames(summary) {
  if (!summary) return "";
  if (summary.kind === "seq") return `${summary.firstFrame}–${summary.lastFrame} (${summary.frameCount} fr)`;
  return summary.kind === "vid" ? "video" : "";
}

export function formatBytes(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
