import { type AnySpec, type ReadSpecFile, type SpecDocs } from "../core/spec-docs";
import { findable, SPEC_ROOT_FILE, type SpecFolder } from "../core/spec-folders";
import { onDemand } from "../core/on-demand";
import { otherSpecs, type SpecIndex } from "../graph/around";
import { BANNER_START, hasBoardBanner } from "../plan/banner";
import type { PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import type { DocTexts } from "./doc-texts";

export interface IndexedSpecs extends SpecIndex {
  // Every spec with the documents that say what it is, without its phases.
  guides(): SpecDocs[];
  // Their plan is on a board that can't be read here.
  offBoard(): string[];
}

interface Folder { path: string; files: string[] }

const SPEC_FILE = /^((?:[^/]+\/)?docs\/specs\/[^/]+)\/(.+)$/;
const TOP_ROOT = "docs/specs/";

// `own`: specs that are read whole from this checkout. `late`: a file that nobody listed, asked for by a plan that names it.
export function specIndex(texts: DocTexts, plans: PlanSource, own: readonly SpecFolder[], late: (path: string) => string | undefined): IndexedSpecs {
  const folders = foldersOf(texts.paths());
  const here = new Map(own.map(spec => [spec.name, spec]));
  const names = new Set([...folders.keys(), ...here.keys()]);
  const { onBoard, waiters } = onDemandBoard(plans, names);
  // The specs whose files of this kind fit, of those that hold one of the words.
  function found(kind: (file: string) => boolean, words: readonly string[], fits: (text: string) => boolean, among: (name: string) => boolean = () => true): string[] {
    const owners = new Map([...folders].filter(([name]) => among(name))
      .flatMap(([name, { path, files }]) => files.filter(kind).map((file): [string, string] => [path + "/" + file, name])));
    return [...texts.holding([...owners.keys()], words)].flatMap(([path, text]) => fits(text) ? [owners.get(path)!] : []);
  }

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
      const named = namedIn(targets), inFrontmatter = (text: string) => named(frontmatterOf(text));
      return [...new Set([
        ...found(file => file === SPEC_ROOT_FILE, targets, inFrontmatter),
        // The board has the waits of a plan that is on it.
        ...found(file => file.startsWith("phases/"), targets, inFrontmatter, name => !onBoard(name)),
        ...targets.flatMap(target => waiters().get(target) ?? []),
      ])];
    },
    sharing: paths => found(file => file === "code-map.md", paths, text => paths.some(path => text.includes("`" + path + "`"))),
    guides: () => opened([...folders.keys()], (_, file) => file === SPEC_ROOT_FILE || file === "progress.md"),
    offBoard: () => found(file => file === "progress.md", [BANNER_START], hasBoardBanner, name => !here.has(name) && !onBoard(name)),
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

const BOARD_SPEC = /^specs\/([^/]+)\/(?:spec\.json$|phases\/)/;

// Read once, and only when somebody asks who points at a spec.
function onDemandBoard(plans: PlanSource, names: ReadonlySet<string>) {
  const view = recordViewOf(plans.record);
  const read = onDemand(() => {
    const waiters = new Map<string, string[]>(), specs = new Set<string>();
    for (const path of view?.paths() ?? []) {
      const owner = BOARD_SPEC.exec(path)?.[1];
      if (!owner) continue;
      if (path.endsWith("/spec.json")) specs.add(owner);
      else for (const target of otherSpecs(edgesOf(view!.doc(path)), names)) waiters.set(target, [...waiters.get(target) ?? [], owner]);
    }
    return { waiters, specs };
  });
  return { onBoard: (name: string) => read().specs.has(name), waiters: () => read().waiters };
}

const EDGES = new Set(["needs", "needsMerged", "needsDeployed", "sameFilesAs"]);

function edgesOf(doc: unknown): string[] {
  if (typeof doc !== "object" || doc === null) return [];
  return Object.entries(doc).flatMap(([key, value]) => EDGES.has(key) && Array.isArray(value) ? value.filter(ref => typeof ref === "string") : []);
}

const FENCE = "---";

// Everything when it has no plain end: searching too much is harmless.
function frontmatterOf(text: string): string {
  const end = text.indexOf("\n" + FENCE, FENCE.length);
  return end < 0 ? text : text.slice(0, end);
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

