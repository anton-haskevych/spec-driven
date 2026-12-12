import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { readClaimDocuments } from "../claims/read-documents";
import { validClaimSha } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef, type Holder } from "../claims/remote-payload";
import { claimsDir } from "../claims/store";
import type { PickupTarget } from "../commands/managed-pickup-plan";
import { runnerName, type Git } from "../core/git";
import { noteBody, noteFileText } from "../core/handoff-note";
import { phaseInFlightFile } from "../core/in-flight";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { SpecFolder } from "../core/spec-folders";
import { loadSettings, SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import type { RecordView } from "../record/view";
import { readSessionDoc, sameActor, sessionDocPath } from "../sessions/session-doc";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { recordViewOf } from "../record/read";
import type { SessionRef } from "./sessions";

export type Registration = { kind: "registered"; sha: string } | { kind: "skipped"; reason: "branch" | "board-off" };

export function editRegistration(
  git: Git, cwd: string, target: PickupTarget, own: SessionRef, holder: Holder, registration: Registration, view?: RecordView,
): boolean {
  const settings = loadSettings(cwd);
  if (settings.docs !== target.docs) return false;
  if (target.docs === "branch" || !settings.board.record)
    return registration.kind === "skipped" && registration.reason === (target.docs === "branch" ? "branch" : "board-off");
  const doc = readSessionDoc(view?.doc(sessionDocPath(own))).doc;
  return registration.kind === "registered" && validClaimSha(registration.sha) && !!doc && view?.tip.kind === "at"
    && git.out(["--no-replace-objects", "merge-base", "--is-ancestor", registration.sha, view.tip.sha]).ok
    && sameActor(doc, { ref: own, host: holder.host }) && doc.who === holder.user && doc.mode === "execute"
    && doc.tree === basename(cwd) && doc.branch === target.branch && doc.spec === target.spec;
}

export function editRefs(git: Git, inputs: RuntimeBoardInputs, target: PickupTarget, head: string): boolean {
  const main = inputs.base.sha;
  const tip = recordViewOf(inputs.plans.record)?.tip;
  const record = tip?.kind === "at" ? tip.sha : undefined;
  const branch = "refs/heads/" + target.branch;
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", branch, RECORD_REF, CLAIM_REFS + "/*"], NETWORK);
  if (!listed.ok || !validClaimSha(main) || !validClaimSha(head)) return false;
  const rows = listed.value.split("\n");
  const published = rows.find((row) => row.endsWith("\t" + branch))?.split("\t")[0];
  if (!published || !validClaimSha(published) || !validClaimSha(target.head)) return false;
  const refs = ["ref: refs/heads/" + target.defaultBranch + "\tHEAD", main + "\tHEAD", published + "\t" + branch];
  if (record) refs.push(record + "\t" + RECORD_REF);
  for (const { sha, document: { claim } } of inputs.remoteDocuments ?? []) refs.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  const ancestor = (from: string, to: string) => git.out(["--no-replace-objects", "merge-base", "--is-ancestor", from, to]).ok;
  return isDeepStrictEqual(rows.sort(), refs.sort()) && ancestor(target.head, published) && ancestor(published, head);
}

export function editCheckout(
  git: Git, cwd: string, target: PickupTarget, head: string, inputs: RuntimeBoardInputs, holder: Holder,
): boolean {
  const dir = claimsDir(git);
  if (!dir.ok || inputs.currentPath !== cwd || realpathSync(cwd) !== cwd) return false;
  const legacy = inputs.snapshot.coverage.find(({ source }) => source.runtime === "claude")?.source;
  const claims = readClaimDocuments(dir.value, legacy ? { runtime: "claude", key: legacy.key } : undefined);
  const user = runnerName(git);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const tip = git.out(["rev-parse", "HEAD"]);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  if (!claims.ok || !isDeepStrictEqual(claims.value, inputs.documents) || !user.ok || user.value !== holder.user
    || !root.ok || root.value !== cwd || !tip.ok || tip.value !== head || !branch.ok || branch.value !== "refs/heads/" + target.branch
    || !verifiedIndexForRemoval(git)) return false;
  const settings = join(cwd, SETTINGS_FILE);
  const file = lstatSync(settings, { throwIfNoEntry: false });
  const stored = git.out(["--no-replace-objects", "ls-tree", target.head, "--", SETTINGS_FILE]);
  if (!stored.ok || !git.out(["--no-replace-objects", "diff", "--quiet", target.head, inputs.base.sha, "--", SETTINGS_FILE]).ok) return false;
  if (!stored.value) return !file;
  const expected = git.run(["--no-replace-objects", "show", target.head + ":" + SETTINGS_FILE]);
  return !!file?.isFile() && realpathSync(settings) === settings && !expected.code && expected.stdout === readIfPresent(settings);
}

export type EditEffect = (context: { folder: SpecFolder; phase: string; joined: boolean; previous?: string }) => Result<true>;

export function fileHandoffNote(note: string): EditEffect {
  return ({ folder, phase, joined, previous }) => {
    if (joined || !noteBody(note)) return { ok: false, reason: "nonempty handoff note for a file plan required" };
    const file = join(folder.dir, phaseInFlightFile(phase));
    const parent = dirname(file);
    const unsafe = { ok: false, reason: "handoff note changed or unavailable, preserve the existing note" } as const;
    if (realpathSync(folder.dir) !== folder.dir) return unsafe;
    if (!lstatSync(parent, { throwIfNoEntry: false })) mkdirSync(parent);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!lstatSync(parent).isDirectory() || (stat && !stat.isFile())) return unsafe;
    const text = noteFileText(note, previous, phase);
    return text && changeIfUnchanged(file, previous, text) ? { ok: true, value: true } : unsafe;
  };
}
