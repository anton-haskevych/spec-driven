import type { FileChange, Tip } from "../core/land-on-ref";
import type { Result } from "../core/result";
import { blobVersion, isPlainObject, parseDoc } from "./document";
import { META_PATH } from "./layout";
import type { RecordPort } from "./ref";

export interface RecordView {
  tip: Tip;
  // Sorted. The same list every time, so a question per spec stays cheap.
  paths(): readonly string[];
  version(path: string): string | undefined;
  doc(path: string): unknown;
}

// The documents directly in a folder, which ends with a slash. One question per spec is asked of thousands of paths.
export function pathsIn(view: Pick<RecordView, "paths">, folder: string): string[] {
  const paths = view.paths();
  let from = 0;
  for (let to = paths.length; from < to;) {
    const middle = (from + to) >> 1;
    if (paths[middle]! < folder) from = middle + 1;
    else to = middle;
  }
  const inside: string[] = [];
  for (let path = paths[from]; path?.startsWith(folder); path = paths[++from]) if (!path.includes("/", folder.length)) inside.push(path);
  return inside;
}

// Every document read up front: a reader over many specs costs two git spawns, however many it opens.
export function readRecordSnapshot(port: Pick<RecordPort, "blobIdsByPath" | "readBlobs">, tip: string): Result<RecordView> {
  const versions = port.blobIdsByPath(tip);
  if (!versions.ok) return versions;
  const blobs = port.readBlobs([...new Set(versions.value.values())]);
  if (!blobs.ok) return blobs;
  const texts = new Map([...versions.value].map(([path, version]) => [path, blobs.value.get(version) ?? ""]));
  return { ok: true, value: viewOfTexts(texts, { kind: "at", sha: tip }) };
}

export function viewOfTexts(texts: ReadonlyMap<string, string>, tip: Tip): RecordView {
  let paths: readonly string[] | undefined;
  return {
    tip,
    paths: () => paths ??= [...texts.keys()].toSorted(),
    version: (path) => {
      const text = texts.get(path);
      return text === undefined ? undefined : blobVersion(text);
    },
    doc: (path) => {
      const text = texts.get(path);
      return text === undefined ? undefined : parseDoc(text);
    },
  };
}

// The view as it reads once these planned changes land (a change with no text deletes its path).
export function viewWith(view: RecordView, changes: readonly FileChange[]): RecordView {
  const overlay = new Map(changes.map(({ path, text }) => [path, text]));
  const known = new Set(view.paths());
  for (const [path, text] of overlay) {
    if (text === undefined) known.delete(path);
    else known.add(path);
  }
  const paths = [...known].toSorted();
  const changed = <T>(path: string, read: (text: string) => T, prior: (path: string) => T): T | undefined => {
    if (!overlay.has(path)) return prior(path);
    const text = overlay.get(path);
    return text === undefined ? undefined : read(text);
  };
  return {
    tip: view.tip,
    paths: () => paths,
    version: (path) => changed(path, blobVersion, view.version),
    doc: (path) => changed(path, parseDoc, view.doc),
  };
}

export function recordLayout(view: RecordView): number | undefined {
  const meta = view.doc(META_PATH);
  return isPlainObject(meta) && typeof meta.layout === "number" && Number.isSafeInteger(meta.layout) && meta.layout >= 0 ? meta.layout : undefined;
}

export function openRecordView(port: Pick<RecordPort, "blobIdsByPath" | "readBlob">, tip: Tip): Result<RecordView> {
  const versions = tip.kind === "at" ? port.blobIdsByPath(tip.sha) : { ok: true as const, value: new Map<string, string>() };
  if (!versions.ok) return versions;
  const docs = new Map<string, unknown>();
  const paths = [...versions.value.keys()].toSorted();
  const view: RecordView = {
    tip,
    paths: () => paths,
    version: (path) => versions.value.get(path),
    doc(path) {
      const version = versions.value.get(path);
      if (version === undefined) return undefined;
      if (!docs.has(path)) {
        const text = port.readBlob(version);
        docs.set(path, text.ok ? parseDoc(text.value) : undefined);
      }
      return docs.get(path);
    },
  };
  return { ok: true, value: view };
}
