import { type AnySpec, type ReadSpecFile, type SpecDocs } from "../core/spec-docs";
import { findable, SPEC_ROOT_FILE, type SpecFolder } from "../core/spec-folders";
import { otherSpecs, type SpecIndex } from "../graph/around";
import { BANNER_START } from "../plan/banner";
import type { PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import type { DocTexts, Found } from "./doc-texts";

export interface IndexedSpecs extends SpecIndex {
  // Every spec with the documents that say what it is, without its phases.
  guides(): SpecDocs[];
  // Their plan is on a board that can't be read here.
  offBoard(): string[];
}

interface Folder { path: string; files: string[] }

const SPEC_FILE = /^((?:[^/]+\/)?docs\/specs\/[^/]+)\/(.+)$/;
const TOP_ROOT = "docs/specs/";
const BOARD_PHASE = /^specs\/([^/]+)\/phases\//;

// `own`: specs that are read whole from this checkout. `late`: a file that nobody listed, asked for by a plan that names it.
export function specIndex(texts: DocTexts, plans: PlanSource, own: readonly SpecFolder[], late: (path: string) => string | undefined): IndexedSpecs {
  const folders = foldersOf(texts.paths());
  const here = new Map(own.map(spec => [spec.name, spec]));
  const names = new Set([...folders.keys(), ...here.keys()]);
  const nameAt = ({ path }: Found) => {
    const [, folder = ""] = SPEC_FILE.exec(path) ?? [];
    const name = findable(folder);
    return name !== undefined && folders.get(name)?.path === folder ? name : undefined;
  };
  const found = (part: Parameters<DocTexts["holding"]>[0], words: readonly string[], fits: (text: string) => boolean) =>
    texts.holding(part, words).filter(({ text }) => fits(text)).flatMap(hit => nameAt(hit) ?? []);
  let waits: Map<string, string[]> | undefined;

  function docsFor(name: string, folder: Folder, bodies: ReadonlyMap<string, string>): SpecDocs {
    const read: ReadSpecFile = path => {
      const full = folder.path + "/" + path;
      return bodies.get(full) ?? (path.startsWith("phases/") && !folder.files.includes(path) ? late(full) : undefined);
    };
    return { name, path: folder.path, read, has: path => folder.files.some(file => file === path || file.startsWith(path + "/")) };
  }

  function opened(wanted: readonly string[], needed: (name: string, file: string) => boolean): SpecDocs[] {
    const each = wanted.flatMap(name => folders.has(name) ? [{ name, folder: folders.get(name)! }] : []);
    const bodies = texts.read(each.flatMap(({ name, folder }) => folder.files.filter(file => needed(name, file)).map(file => folder.path + "/" + file)));
    return each.map(({ name, folder }) => docsFor(name, folder, bodies));
  }

  return {
    names,
    // The board has the plan of a joined spec, and nobody reads another spec's prose.
    open: (wanted): AnySpec[] => [...wanted.flatMap(name => here.get(name) ?? []),
      ...opened(wanted.filter(name => !here.has(name)), (name, file) => !file.startsWith("phases/") || !plans.isJoined(name))],
    pointingAt(targets) {
      const named = namedIn(targets);
      waits ??= boardWaiters(plans, names);
      return [...new Set([
        ...found("guide", targets, named),
        ...found("phase", targets, named).filter(name => !plans.isJoined(name)),
        ...targets.flatMap(target => waits!.get(target) ?? []),
      ])];
    },
    sharing: paths => found("map", paths, text => paths.some(path => text.includes("`" + path + "`"))),
    guides: () => opened([...folders.keys()], (_, file) => file === SPEC_ROOT_FILE || file === "progress.md"),
    offBoard: () => found("progress", [BANNER_START], () => true).filter(name => !here.has(name) && !plans.isJoined(name)),
  };
}

// Two folders of one name: the top one counts, as in a checkout.
function foldersOf(paths: readonly string[]): Map<string, Folder> {
  const byPath = new Map<string, Folder>();
  for (const each of paths) {
    const [, path, file] = SPEC_FILE.exec(each) ?? [];
    if (!path || !file || findable(path) === undefined) continue;
    const folder = byPath.get(path);
    if (folder) folder.files.push(file);
    else byPath.set(path, { path, files: [file] });
  }
  const folders = new Map<string, Folder>();
  const ordered = [...byPath.values()].toSorted((a, b) => Number(b.path.startsWith(TOP_ROOT)) - Number(a.path.startsWith(TOP_ROOT)) || a.path.localeCompare(b.path));
  for (const folder of ordered) {
    const name = findable(folder.path)!;
    if (folder.files.includes(SPEC_ROOT_FILE) && !folders.has(name)) folders.set(name, folder);
  }
  return folders;
}

function boardWaiters(plans: PlanSource, names: ReadonlySet<string>): Map<string, string[]> {
  const waiters = new Map<string, string[]>();
  const view = recordViewOf(plans.record);
  for (const path of view?.paths() ?? []) {
    const owner = BOARD_PHASE.exec(path)?.[1];
    if (!owner) continue;
    for (const target of otherSpecs(edgesOf(view!.doc(path)), names)) waiters.set(target, [...waiters.get(target) ?? [], owner]);
  }
  return waiters;
}

const EDGES = new Set(["needs", "needsMerged", "needsDeployed", "sameFilesAs"]);

function edgesOf(doc: unknown): string[] {
  if (typeof doc !== "object" || doc === null) return [];
  return Object.entries(doc).flatMap(([key, value]) => EDGES.has(key) && Array.isArray(value) ? value.filter(ref => typeof ref === "string") : []);
}

const NAME_CHARACTER = /[\w-]/;

// The name itself, not a longer one that contains it.
function namedIn(names: readonly string[]): (text: string) => boolean {
  return text => names.some(name => {
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1))
      if (!NAME_CHARACTER.test(text[at - 1] ?? " ") && !NAME_CHARACTER.test(text[at + name.length] ?? " ")) return true;
    return false;
  });
}

