import { realpathSync } from "node:fs";
import { relative } from "node:path";
import type { Reservation } from "../claims/managed";
import { validClaimSha } from "../claims/remote-documents";
import { readClosePlan } from "../close/plan";
import type { CloseScope } from "../close/gather";
import type { Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import { mergeTree } from "../core/merge-tree";
import { NETWORK, pushDeclined, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import { isSpecDocPath, resolveSpec } from "../core/spec-folders";
import { joinedHandoffNote } from "../plan/joined-handoff-note";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { loadSettings, parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { laneOf, phasesOnBranch, specLayout } from "../pr/groups";
import { NOTES_LAYOUT, RECORD_TRACKING_REF } from "../record/layout";
import { recordViewOf } from "../record/read";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { uncommittedPaths } from "../workspaces/changes";
import { divergedOnMain } from "./publish";
import { buildSnapshot, originTip } from "./snapshot";

export interface HandoffRequest {
  spec: string;
  phase: string;
  expected: Reservation;
  head: string;
  defaultBranch: string;
  docs: "branch" | "main";
  plan: { kind: "files" } | { kind: "joined"; recordHead: string };
  note: string | null;
  approvedHeads?: { branch: string; main: string; board: string | null };
}

export function cleanHandoff(git: Git, request: HandoffRequest): Result<true> {
  const head = git.out(["rev-parse", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const paths = uncommittedPaths(git);
  if (!head.ok || !validClaimSha(head.value) || head.value !== request.head || !request.expected.local?.claim.branch ||
    !branch.ok || branch.value !== "refs/heads/" + request.expected.local.claim.branch ||
    !paths.ok || paths.value.length || !verifiedIndexForRemoval(git)) {
    return { ok: false, reason: "handoff needs a clean, verified checkout at the claimed branch and expected commit" };
  }
  return { ok: true, value: true };
}

function publishedRecord(git: Git, request: HandoffRequest): boolean {
  const { plan, spec, phase } = request;
  if (plan.kind !== "joined" || !validClaimSha(plan.recordHead)) return false;
  return git.out(["--no-replace-objects", "merge-base", "--is-ancestor", plan.recordHead, RECORD_TRACKING_REF]).ok &&
    git.out(["--no-replace-objects", "diff", "--quiet", plan.recordHead, RECORD_TRACKING_REF, "--",
      specDocPath(spec), phaseDocPath(spec, phase)]).ok;
}

export interface PublicationScope extends Pick<CloseScope, "defaultBranch" | "spec" | "specDir" | "docs"> {
  board: boolean;
  handoffFiles: string[];
}

export type HandoffScope = CloseScope & PublicationScope;

export function handoffScope(git: Git, projectDir: string, request: HandoffRequest, now: Date): Result<HandoffScope> {
  const { spec, phase, defaultBranch, docs, plan, note } = request;
  const branch = request.expected.local?.claim.branch;
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const specDir = relative(realpathSync(projectDir), realpathSync(folder.dir)) + "/";
  const settings = loadSettings(projectDir);
  if (settings.docs !== docs || !isSpecDocPath(specDir) || specDir !== relative(projectDir, folder.dir) + "/") {
    return { ok: false, reason: "project settings or spec location changed" };
  }
  const read = readClosePlan(git, { projectDir, spec, now, fetch: true });
  if (!read.ok) return read;
  const { plans, readBoard } = read.value;
  const joined = plans.joined(spec);
  if (joined ? !settings.board.record || !publishedRecord(git, request) : plan.kind !== "files") {
    return { ok: false, reason: "published board plan does not match this handoff" };
  }
  const state = plans.state(folder);
  const layout = specLayout(state, joined?.spec.specBranch);
  const matches = state.phases.filter((row) => row.id === phase);
  const target = matches[0];
  if (matches.length !== 1 || !target?.entry || !branch || branch === defaultBranch || laneOf(layout, branch) !== undefined ||
    !phasesOnBranch(layout, branch).includes(target) || layout.finalPr?.head === branch) {
    return { ok: false, reason: "handoff requires the phase's ordinary PR branch" };
  }
  const recordNote = joined && joined.spec.layout >= NOTES_LAYOUT;
  // The display appends the question history. Compare the approved text
  // with the stored note itself, retaining the separate open-question check.
  const displayed = state.inFlight?.find(row => row.file === phaseInFlightFile(phase));
  let actual = displayed?.text;
  if (recordNote && note !== null) {
    const view = recordViewOf(plans.record);
    actual = view && joinedHandoffNote(view, spec, phase)?.note;
  }
  if (note === null ? !target.done || actual !== undefined : !note.trim() || actual !== note) {
    return { ok: false, reason: "phase note changed or incomplete" };
  }
  if (!recordNote && note !== null) {
    const file = git.run(["--no-replace-objects", "show", request.head + ":" + specDir + phaseInFlightFile(phase)]);
    if (file.code || file.stdout !== note) return { ok: false, reason: "phase note is not committed" };
  }
  const paths = ["CLAUDE.md", "progress.md", target.pointer].map((file) => specDir + file);
  if (!git.out(["--literal-pathspecs", "ls-files", "--error-unmatch", "--", ...paths]).ok) {
    return { ok: false, reason: "phase or plan is not tracked" };
  }
  const handoffFiles = [specDir + target.pointer, ...(recordNote ? [] : [specDir + phaseInFlightFile(phase)])];
  return { ok: true, value: { spec, specDir, branch, defaultBranch, docs, layout, readBoard, also: [], board: settings.board.record, handoffFiles } };
}

function policyMatches(git: Git, main: string, scope: PublicationScope): boolean {
  if (!git.out(["diff", "--quiet", main, "HEAD", "--", SETTINGS_FILE]).ok) return false;
  const file = git.out(["ls-tree", main, "--", SETTINGS_FILE]);
  if (!file.ok) return false;
  if (!file.value) return scope.docs === "branch" && !scope.board;
  const text = git.out(["show", main + ":" + SETTINGS_FILE]);
  if (!text.ok) return false;
  const parsed = parseSettings(text.value);
  return !parsed.problems.length && parsed.settings.docs === scope.docs && parsed.settings.board.record === scope.board;
}

export interface Publication {
  main: string;
  publish?: string;
}

function scopedTree(git: Git, base: string, tree: string, specDir: string): boolean {
  const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", base, tree]);
  return !diff.code && diff.stdout.split("\0").every((path) => !path || path.startsWith(specDir));
}

export function preparePublication(git: Git, scope: PublicationScope): Result<Publication> {
  const { defaultBranch, spec, specDir } = scope;
  if (!git.out(["check-ref-format", "refs/heads/" + defaultBranch]).ok) return { ok: false, reason: "invalid default branch" };
  const fetched = git.out(["fetch", "-q", "--no-tags", "origin",
    "+refs/heads/" + defaultBranch + ":refs/remotes/origin/" + defaultBranch], NETWORK);
  if (!fetched.ok) return fetched;
  const tip = originTip(git, defaultBranch);
  if (!tip.ok) return tip;
  const main = tip.value;
  if (!policyMatches(git, main, scope)) return { ok: false, reason: "project settings differ from origin" };
  const log = git.run(["--no-replace-objects", "log", "--cc", "--no-renames", "--format=", "--name-only", "-z", main + "..HEAD"]);
  const outside = (path: string) => isSpecDocPath(path) && !path.startsWith(specDir);
  if (log.code || log.stdout.split("\0").some(outside)) return { ok: false, reason: "unverified commits or other spec docs on branch" };
  if (scope.docs === "branch") return { ok: true, value: { main } };

  const snapshot = buildSnapshot(git, { main, spec });
  if (!snapshot.ok) return snapshot;
  if (snapshot.value.deleted.length) return { ok: false, reason: "docs deletions need separate reconciliation" };
  const destination = (tree: string) => git.out(["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet", tree, "HEAD", "--", ...scope.handoffFiles]);
  const mismatch = { ok: false, reason: "phase or note would differ on the default branch" } as const;
  if (snapshot.value.kind === "nothing") return destination(main).ok ? { ok: true, value: { main } } : mismatch;
  const { commit, base, files } = snapshot.value;
  if (files.some(outside) || !scopedTree(git, base, commit, specDir) || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", base, main]).ok) {
    return { ok: false, reason: "snapshot would publish unrelated history" };
  }
  const tree = mergeTree(git, main, commit);
  if (tree.kind !== "clean") return { ok: false, reason: tree.kind === "conflict" ? divergedOnMain(tree.paths) : tree.reason };
  if (!destination(tree.tree).ok) return mismatch;
  if (!scopedTree(git, main, tree.tree, specDir)) {
    return { ok: false, reason: "snapshot changes paths outside the handoff" };
  }
  const merged = git.out(["commit-tree", tree.tree, "-p", main, "-p", commit, "-m", "docs(spec): publish " + spec]);
  return merged.ok ? { ok: true, value: { main, publish: merged.value } } : merged;
}

export function publishedFeature(git: Git, branch: string, head: string) {
  const ref = "refs/heads/" + branch;
  if (!validClaimSha(head) || !git.out(["check-ref-format", ref]).ok) return false;
  const remote = git.run(["ls-remote", "--refs", "origin", ref], NETWORK);
  return remote.code === 0 && !remote.stderr && remote.stdout === head + "\t" + ref + "\n";
}

export function sendPublication(git: Git, scope: Pick<CloseScope, "branch" | "defaultBranch">, head: string, prepared: Publication,
  expected?: HandoffRequest["approvedHeads"], plan?: HandoffRequest["plan"]): Result<true> & { unacknowledged?: true; declined?: true } {
  const refs = ["refs/heads/" + scope.branch];
  const specs = [head + ":" + refs[0]];
  if (prepared.publish) {
    const main = "refs/heads/" + scope.defaultBranch;
    refs.push(main);
    specs.push(prepared.publish + ":" + main);
  }
  const leases: string[] = [];
  if (expected) {
    const changed = { ok: false, reason: "approved origin tips changed or publication is not a fast-forward" } as const;
    if (prepared.main !== expected.main || scope.branch === scope.defaultBranch) return changed;
    if (head === expected.branch && !prepared.publish) {
      return publishedFeature(git, scope.branch, head) ? { ok: true, value: true } : changed;
    }
    for (const [index, ref] of refs.entries()) {
      const from = index === 0 ? expected.branch : expected.main;
      const to = index === 0 ? head : prepared.publish;
      if (!to || !validClaimSha(from) || !validClaimSha(to) || from === to || !git.out(["check-ref-format", ref]).ok
        || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", from, to]).ok) return changed;
      leases.push("--force-with-lease=" + ref + ":" + from);
    }
  }
  const sent = git.run(["push", "--porcelain", "--atomic", "--no-follow-tags", "--recurse-submodules=no", ...leases, "origin", ...specs], NETWORK);
  if (sent.code || refs.some((ref, i) => pushOutcome(sent, ref).kind !== "pushed"
    || (expected && !sent.stdout.split("\n").some(line => line.startsWith(" \t" + specs[i] + "\t"))))) {
    const rows = sent.stdout.split("\n").filter(line => line.includes("\t"));
    const declined = sent.code === 1 && expected && (plan?.kind === "files"
      || (plan?.kind === "joined" && !prepared.publish && expected.board === plan.recordHead))
      && rows.length === specs.length && refs.every((ref, i) => pushDeclined(sent, ref)
        && rows.some(line => line.startsWith("!\t" + specs[i] + "\t") && line.split("\t").length === 3));
    const missing = expected && (prepared.publish || (plan?.kind === "joined" && expected.board === plan.recordHead))
      && refs.some(ref => pushOutcome(sent, ref).kind === "offline")
      && refs.every(ref => pushOutcome(sent, ref, "refused").kind !== "refused");
    return { ok: false, reason: "handoff push refused or unknown, refresh origin and retry with the same committed work",
      ...(missing && { unacknowledged: true }), ...(declined && { declined: true }) };
  }
  return { ok: true, value: true };
}
