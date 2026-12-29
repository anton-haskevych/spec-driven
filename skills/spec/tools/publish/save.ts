import { projectChanged } from "../core/command-change";
import { fastForward } from "../core/fast-forward";
import type { Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import { codeOnDefaultBranch, countCommits, type PushGate } from "./push";
import { publishSnapshot } from "./publish";
import type { PushWatch } from "./push-watch";
import { publishLines, remoteLine } from "./render";
import { openSave, releaseSnapshotTurn, type Save } from "./save-attempt";
import { changedPaths, commitAt, requireValue } from "./save-scope";
import { advertised, containsCommit, reconcile, send, trackBranch } from "./save-send";
import { pinDefault } from "./snapshot";
import { syncLine, syncMain } from "./sync-main";

function initial(save: Save, lines: string[]) {
  const { scope: { main, branch, command }, git, state } = save;
  const tip = pinDefault(git, main, NETWORK);
  save.check(state.source);
  if (branch === main) {
    const sync = syncMain(git, main, { tip, source: state.source });
    if (sync.kind === "updated" || sync.kind === "refused") lines.push(syncLine(sync)!);
    if (sync.kind === "refused") throw Error("nothing pushed, because main could not be brought up to date (above)");
    if (sync.kind === "not-default") throw Error("checkout changed");
    if (sync.kind === "updated" && sync.target) state.source = sync.target;
  }
  const base = requireValue(tip);
  const expected = branch === main ? base : advertised(git, branch);
  const range = (expected || base) + ".." + state.source;
  if (branch === main) {
    const refusal = codeOnDefaultBranch(git, main, range);
    if (refusal) throw Error(refusal);
  }
  const paths = changedPaths(git, expected || base, state.source);
  state.first = { branch, commits: requireValue(countCommits(git, ["--first-parent", range])),
    behind: branch === main ? 0 : requireValue(countCommits(git, [state.source + ".." + base])) };
  if (send(save, { step: "branch", branch, expected, commit: state.source, paths }, state.source) === "race")
    throw Error("origin/" + branch + " changed before " + command);
}

export interface SendResult {
  retry?: boolean;
  kind: "sent" | "recovered" | "stopped";
  report: string;
}

export const stopped = (report: string): SendResult => ({ kind: "stopped", report });

export function authorSave(git: Git, main: string, command: string, gate: PushGate, spec?: string, watch?: PushWatch): SendResult {
  let kind: SendResult["kind"] = "stopped";
  let save: Save | undefined;
  const lines: string[] = [];
  try {
    save = openSave(git, main, command, gate, spec, { adopts: true });
    save.watch = watch;
    const hold = gate(save.scope.branch, undefined);
    if (hold?.lost) throw Error(hold.reason);
    if (reconcile(save) === "never arrived" || save.isForeign) save.restart();
    releaseSnapshotTurn(save);
    const recovered = !!save.state.accepted;
    if (!recovered) initial(save, lines);
    const { scope: { branch }, state } = save;
    const first = state.first!;
    lines.push(remoteLine(first, main));
    if (state.accepted === "branch" && commitAt(git) === state.source) trackBranch(git, branch);
    if (command === "publish-docs" && branch === main)
      lines.push("publish-docs: on " + main + " — the push published the docs");
    if (command === "publish-docs" && branch !== main) finishFeature(save, lines);
    save.finish();
    if (first.commits || state.snapshot) projectChanged();
    kind = recovered ? "recovered" : "sent";
  } catch (error) {
    if (save && !save.state.pending && !save.state.accepted) {
      try { save.finish(); } catch { lines.push("Publication evidence changed. Preserve the original save."); }
    }
    lines.push(command + ": " + (error instanceof Error ? error.message : "publication unavailable"));
  } finally {
    save?.close();
  }
  return { kind, report: [...lines, ...save?.state.warnings ?? []].join("\n") };
}

function snapshot(save: Save) {
  const result = publishSnapshot(save);
  if (!result.ok && result.diverged) save.finish();
  return requireValue(result);
}

export function mergeIntoCheckout(save: Save, target: string) {
  const { state, git } = save;
  const head = commitAt(git);
  if (head !== target) {
    save.check(state.source);
    const result = fastForward(git, target);
    if (!result.ok) throw Error("snapshot merge failed: " + result.reason);
  }
  save.check(target);
}

function finishFeature(save: Save, lines: string[]) {
  const { scope: { branch, main }, state, git } = save;
  const first = state.first!;
  const published = state.accepted === "branch" ? snapshot(save) : state.snapshot!;
  releaseSnapshotTurn(save);
  if (published.kind === "nothing") {
    lines.push(...publishLines(published, main));
    return;
  }
  const value = published;
  lines[0] = remoteLine(first, main, value.sha);
  lines.push(...publishLines({ ...value, kind: "published", snapshotMerged: { ok: true, value: undefined } }, main));
  if (state.accepted !== "final") {
    if (!state.merge) {
      const tree = requireValue(git.out(["rev-parse", state.source + "^{tree}"]));
      state.merge = requireValue(git.out(["commit-tree", tree, "-p", state.source, "-p", value.snapshot,
        "-m", "Merge document snapshot " + value.snapshot]));
      save.record();
    }
    mergeIntoCheckout(save, state.merge);
    if (!containsCommit(git, state.merge, value.snapshot)) throw Error("snapshot absent from branch");
    const proposal = { step: "final" as const, branch, expected: state.source, commit: state.merge, paths: [...value.files, ...value.deleted] };
    if (send(save, proposal, state.merge) === "race") throw Error("feature branch changed after snapshot");
  }
  lines[0] = remoteLine({ ...first, commits: first.commits + 1 }, main, value.sha);
}
