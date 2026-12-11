import { formatVersion } from "./fsAccess.js";

// A submission carries two numbers:
//   internal (i014) — the artist's own render / Nuke version it came from
//   review   (v003) — the app's submission count, the only one clients see
// Together, internal first: i014_v003, the same as in the proxy's file name
// (<shot>_i014_v003_vid_proxy.mp4). The internal number is stored on the
// version's versionHistory entry; for submissions from before it was
// recorded, it's read from the name of the render they were made from.

export const formatInternal = (n) => `i${String(n).padStart(3, "0")}`;

// "066_030_comp_v014.mov" / "066_030_comp_v014.1001.exr" -> 14. The last
// v-number in the name counts; null if there isn't one.
export function internalFromName(name) {
  const found = [...String(name ?? "").matchAll(/(?:^|[^a-z0-9])v(\d{1,5})(?!\d)/gi)];
  return found.length ? Number(found.at(-1)[1]) : null;
}

export function internalVersion(task, version) {
  const entry = (task?.versionHistory ?? []).find((v) => Number(v.version) === Number(version));
  return entry?.internal ?? internalFromName(task?.sourceFiles?.[version]?.names?.[0]);
}

// "i014_v003", or just "v003" when the internal number isn't known.
export function versionLabel(task, version) {
  const internal = internalVersion(task, version);
  return internal == null ? formatVersion(version) : `${formatInternal(internal)}_${formatVersion(version)}`;
}

// The render a version was made from, as the artist named it ("" if it
// wasn't recorded).
export function sourceRenderName(task, version) {
  const source = task?.sourceFiles?.[version];
  if (!source?.names?.length) return "";
  return source.names.length > 1 ? `${source.names[0]} (${source.names.length} frames)` : source.names[0];
}

// A proxy's name without the internal number, for anything leaving the studio.
export const clientProxyName = (name) => name.replace(/_i\d{3,}(?=_v\d{3,}_)/i, "");
