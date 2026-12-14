import { relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { formatTickedItem, isOpenItem } from "../core/checkbox";
import { fullCommit } from "../core/commit";
import { gateItemText } from "../core/gate";
import type { Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import { allTasksDone, entryTaskCount } from "../core/phase-entry";
import { isSpecDocPath } from "../core/spec-folders";
import type { PhaseState, SpecState } from "../core/spec-state";
import { tickPhaseLine } from "../phases/progress-lines";
import { SETTINGS_FILE } from "../playbook/settings";
import type { SyncRequest } from "../publish/managed-sync";
import type { SessionRef } from "../runtime/sessions";
import { sameSource } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { freshNotes, noPriorNotes } from "./managed-pickup-fresh";
import type { PickupTarget } from "./managed-pickup-plan";

export interface Predecessor {
  phase: string;
  note: string;
}

type Scope = { cwd: string; own: SessionRef; target: PickupTarget; main: string };
const proofs = new WeakMap<Predecessor, Scope>();

export function consumePredecessor(proof: Predecessor, cwd: string, own: SessionRef, request: SyncRequest) {
  const saved = proofs.get(proof);
  proofs.delete(proof);
  const { main, head, docs, phase, spec, defaultBranch, expected } = request;
  const branch = expected.local?.claim.branch;
  return !!saved && request.plan.kind === "files" && request.note === null && isDeepStrictEqual(saved, {
    cwd, own, main, target: { head, docs, phase, spec, defaultBranch, branch, fresh: true },
  });
}

function finalTick(before: string, after: string) {
  if (entryTaskCount(before).unchecked !== 1 || !allTasksDone(entryTaskCount(after))) return false;
  const lines = before.split("\n"), changed = after.split("\n");
  if (lines.length !== changed.length) return false;
  const edits = lines.flatMap((line, i) => line !== changed[i] ? [i] : []);
  const index = edits[0];
  if (edits.length !== 1 || index === undefined) return false;
  const original = lines[index]!;
  if (!isOpenItem(original) || gateItemText(original)) return false;
  const next = changed[index];
  const checked = formatTickedItem(original);
  return next?.startsWith(checked + " — ") && !!next.slice(checked.length + 3).trim();
}

function history(git: Git) {
  const read = (...args: string[]) => {
    const result = git.run(["--no-replace-objects", "--literal-pathspecs", ...args],
      { timeoutMs: 10_000, env: { GIT_NO_LAZY_FETCH: "1" } });
    if (!result.code && !result.stderr && !result.stdout.includes("\uFFFD")) return result.stdout;
  };
  const commit = (sha: string) => {
    if (!fullCommit(sha)) return;
    const headers = read("cat-file", "commit", sha)?.split("\n\n", 1)[0]?.split("\n");
    const tree = headers?.[0]?.slice(5);
    if (!tree || !headers?.[0]?.startsWith("tree ") || !fullCommit(tree)) return;
    const parents = headers.filter(line => line.startsWith("parent ")).map(line => line.slice(7));
    if (parents.every(fullCommit)) return { tree, parents };
  };
  const changed = (from: string, to: string, ...paths: string[]) => {
    const diff = read("diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", from, to, "--");
    return diff !== undefined && isDeepStrictEqual(diff.split("\0").sort(), [...paths, ""].sort());
  };
  return { read, commit, changed };
}

export function publishedStart(git: Git, cwd: string, target: PickupTarget, own: SessionRef, main: string,
  state: SpecState, base: SpecState) {
  const { head, docs, branch, defaultBranch, spec, phase } = target;
  const [previous, next] = state.phases;
  const prior = base.phases[0];
  if (!target.fresh || docs !== "main" || (own.source.runtime !== "codex" && !sameSource(own.source, CLAUDE_CODE_SOURCE))
    || !fullCommit(main) || !fullCommit(head)
    || !previous?.done || !previous.entry || !prior?.done || prior.entry !== previous.entry || prior.id !== previous.id
    || !next?.entry || next.id !== phase || next.done || base.phases[1]?.pointer !== next.pointer || base.phases[1]?.id !== phase
    || !isDeepStrictEqual(next.edges.needs, [previous.id])
    || next.edges.pr !== previous.edges.pr || next.edges.needsDeployed.length || next.edges.sameFilesAs.length) return;
  const dir = relative(cwd, state.spec.dir) + "/";
  if (!isSpecDocPath(dir) || state.spec.name !== spec || base.spec.name !== spec) return;
  const first = dir + previous.pointer;
  const second = dir + next.pointer;
  const notePath = dir + phaseInFlightFile(previous.id);
  const progress = dir + "progress.md";
  const notes = freshNotes(state.spec.dir, next);
  if (!noPriorNotes(git, cwd, target, notes) || !noPriorNotes(git, cwd, { ...target, head: main }, notes)) return;
  const { read, commit, changed } = history(git);
  const publish = commit(main);
  const feature = commit(head);
  if (publish?.parents.length !== 2 || !feature) return;
  const [baseMain, snapshot] = publish.parents;
  if (!baseMain || !snapshot || !isDeepStrictEqual(commit(snapshot), { tree: publish.tree, parents: [baseMain] })
    || !changed(baseMain, main, first, progress, notePath)) return;
  const synced = feature.parents.length === 2;
  const sent = synced ? feature.parents[0] : head;
  if (!sent || (synced && (feature.parents[1] !== main || commit(sent)?.tree !== feature.tree))) return;
  const released = commit(sent);
  const tick = released?.parents[0];
  if (!tick || released?.parents.length !== 1 || !changed(tick, sent, notePath)) return;
  const completion = commit(tick);
  const start = completion?.parents[0];
  if (!start || completion?.parents.length !== 1 || !changed(start, tick, first, progress)
    || read("merge-base", "--all", sent, main) !== baseMain + "\n"
    || read("diff", "--quiet", main, head, "--", dir, SETTINGS_FILE) !== "") return;
  const log = ["log", "--full-history", "--diff-merges=separate", "--no-renames", "--format=", "--name-status", "-z"];
  if (read(...log, head, main, "--", second) !== "A\0" + second + "\0"
    || read(...log, baseMain, "--", progress) !== "A\0" + progress + "\0"
    || read("rev-list", "--max-count=1", "--merges", baseMain + ".." + start) !== "") return;
  const changedPaths = read("log", "--no-renames", "--format=", "--name-only", "-z", baseMain + ".." + start);
  if (changedPaths === undefined || changedPaths.split("\0").some(path => path === SETTINGS_FILE || isSpecDocPath(path))) return;
  const old = read("cat-file", "blob", baseMain + ":" + first);
  const before = read("cat-file", "blob", baseMain + ":" + progress);
  const after = read("cat-file", "blob", main + ":" + progress);
  const note = read("cat-file", "blob", main + ":" + notePath);
  const priorNote = read("ls-tree", baseMain, "--", notePath);
  if (!old || !finalTick(old, previous.entry) || !before || before === after || tickPhaseLine(before, previous.pointer) !== after
    || priorNote === undefined || !note?.trim()
    || state.inFlight?.find(row => row.file === phaseInFlightFile(previous.id))?.text !== note) return;
  if (priorNote) {
    const original = read("cat-file", "blob", baseMain + ":" + notePath);
    if (!priorNote.startsWith("100644 blob ") || !original?.trim() || original === note) return;
  } else if (read(...log, baseMain, "--", notePath) !== "") return;
  const proof = Object.freeze({ phase: previous.id, note });
  if (!synced) proofs.set(proof, { cwd, own: structuredClone(own), main,
    target: { spec, phase, branch, defaultBranch, docs, head, fresh: true } });
  return { proof, synced };
}
