import { hasCommit } from "../core/local-commits";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { docsOf } from "../core/spec-docs";
import { findSpecs, listSpecs, type SpecFolder } from "../core/spec-folders";
import { endedByStatus, loadCheckWaiters, specsAround, type SpecNodes } from "../graph/around";
import { loadNodes, markRequiredChecks, nodesFromSpecs, type SpecNode } from "../graph/nodes";
import { read } from "../hub/open";
import { hasBoardBanner } from "../plan/banner";
import type { PlanSource } from "../plan/read-plans";
import type { AnySpec } from "../core/spec-docs";
import { sharedMain } from "../sync/shared";
import { fromHub } from "../workspaces/clone-hub";
import { editedHere } from "../workspaces/edited-here";
import { FILES_LAYOUT } from "./committed-files";
import { textsInHub, textsInMemory, withChanges, type DocTexts } from "./doc-texts";
import { newestMain } from "./newest-main";
import { documentsAt } from "./main-documents";
import { specIndex, type IndexedSpecs } from "./spec-index";

export interface LoadedSpecs {
  nodes: SpecNodes;
  // Every spec there is, loaded or not.
  names: ReadonlySet<string>;
  // Specs whose plan is on a board that can't be read here.
  offBoard: string[];
}

// The named specs as they are in this checkout, with what an answer about them needs from the others. Those are main's, with
// the files that this checkout changed laid over them. Without a main to read every spec comes from this checkout.
// `mentioned`: words of a request that may name specs they aren't linked to yet.
export function loadSpecsAround(projectDir: string, names: readonly string[], plans: PlanSource, runner: Runner, mentioned: readonly string[] = []): LoadedSpecs {
  const own = names.flatMap(name => findSpecs(projectDir, name).slice(0, 1));
  const loaded = withIndex(projectDir, own, plans, runner, index => {
    const nodes = specsAround([...names, ...mentioned], index, plans);
    return { nodes, names: index.names, offBoard: index.offBoard() };
  });
  return loaded ?? everyFolder(projectDir, plans);
}

// Every spec. `whole` says whose phases somebody wants to see. A spec that isn't wanted and is finished by its status has
// none, and every other one has all its facts.
export function loadEverySpec(projectDir: string, plans: PlanSource, runner: Runner, whole: (guide: SpecNode<AnySpec>) => boolean = () => true): LoadedSpecs {
  const loaded = withIndex(projectDir, [], plans, runner, index => {
    const guides = index.guides();
    const closed = nodesFromSpecs(guides.filter(spec => endedByStatus(spec, plans)), { ...plans, marks: () => [] });
    for (const [name, node] of closed) if (whole(node)) closed.delete(name);
    const nodes: SpecNodes = new Map();
    const load = (wanted: readonly string[]) => {
      for (const [name, node] of nodesFromSpecs(index.open(wanted.filter(name => !nodes.has(name))), plans)) nodes.set(name, node);
    };
    load(guides.map(({ name }) => name).filter(name => !closed.has(name)));
    loadCheckWaiters(nodes, index, load);
    markRequiredChecks(nodes);
    return { nodes: new Map(guides.map(({ name }) => [name, nodes.get(name) ?? closed.get(name)!])), names: index.names, offBoard: index.offBoard() };
  });
  return loaded ?? everyFolder(projectDir, plans);
}

function everyFolder(projectDir: string, plans: PlanSource): LoadedSpecs {
  const nodes: SpecNodes = new Map(loadNodes(projectDir, plans));
  const offBoard = listSpecs(projectDir).filter(({ name }) => !plans.isJoined(name)).filter(spec => hasBoardBanner(docsOf(spec).read("progress.md") ?? ""));
  return { nodes, names: new Set(nodes.keys()), offBoard: offBoard.map(({ name }) => name) };
}

function withIndex<T>(projectDir: string, own: readonly SpecFolder[], plans: PlanSource, runner: Runner, use: (index: IndexedSpecs) => T): T | undefined {
  const git = gitAt(projectDir, runner);
  const commit = mainHere(git);
  const at = commit === undefined ? undefined : git.run(["rev-parse", "--show-prefix"]);
  if (commit === undefined || at?.code !== 0) return undefined;
  const prefix = at.stdout.replace(/\n$/, "");
  const useTexts = (main: DocTexts) => {
    const edited = editedHere(git, projectDir, { commit, prefix, paths: main.paths() });
    return edited && { value: use(specIndex(withChanges(main, edited.files), plans, own, edited.late)) };
  };
  const kept = fromHub(git, (hub, project) => read(hub, db => {
    const isCurrent = db.query("SELECT 1 FROM synced WHERE project = ? AND docs_tip = ? AND docs_layout = ?").get(project, commit, FILES_LAYOUT);
    return isCurrent ? { found: useTexts(textsInHub(db, project, prefix)) } : undefined;
  }));
  if (kept?.ok && kept.value) return kept.value.found?.value;
  // With a hub only what changed since its documents is read, and kept there for the next command. Without one nothing can be
  // kept, so what no answer needs isn't fetched.
  const docs = documentsAt(git, commit, kept ? undefined : { names: new Set(), joined: () => plans.isJoined });
  return docs.ok ? useTexts(textsInMemory(docs.value.files()))?.value : undefined;
}

// The newest main that this clone has. Nobody waits for the network to look at a spec.
function mainHere(git: Git): string | undefined {
  const shared = sharedMain(git);
  const head = shared ? undefined : git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const branch = shared?.name ?? (head?.ok ? head.value.replace(/^origin\//, "") : undefined);
  return branch === undefined ? undefined : newestMain(git, branch, shared, hasCommit).sha;
}

// Whatever stands between the marks of a request, a list or a reference.
export const wordsIn = (request: unknown): string[] => [...new Set(JSON.stringify(request).split(/["\s,#]+/).filter(Boolean))];
