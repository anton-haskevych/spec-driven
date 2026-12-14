import { lstatSync } from "node:fs";
import { basename } from "node:path";
import type { ManagedClaimDeps } from "../claims/managed";
import { validClaimSha } from "../claims/remote-documents";
import { sameHolder } from "../claims/remote-payload";
import { claimFile, claimsDir } from "../claims/store";
import type { Git } from "../core/git";
import { NETWORK, pushOutcome } from "../core/remote-push";
import type { Result } from "../core/result";
import type { HandoffRequest } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { openRecordView } from "../record/view";
import { sameSession } from "../runtime/identity";
import { readSessionDoc, sessionDocPath } from "../sessions/session-doc";
import { canStamp } from "../sessions/stamp";
import type { VerifyLease } from "../workspaces/coordination";

export interface HandoffRecovery {
  request: HandoffRequest;
  main: string;
  board: string | null;
}

export interface HandoffContext {
  git: Git;
  dir: string;
  request: HandoffRequest;
  claims: ManagedClaimDeps;
}

export interface Registration {
  board: string | null;
  registered: boolean;
}

const changed = { ok: false, reason: "cannot verify the original handoff registration" } as const;

export function onlySessionDeleted(git: Git, before: string, after: string, path: string): boolean {
  const diff = git.out(["--no-replace-objects", "diff", "--no-renames", "--name-status", before, after]);
  return diff.ok && diff.value === "D\t" + path;
}

export function registration({ git, dir, claims, request }: HandoffContext, original?: string | null): Result<Registration> {
  const port = gitRecordPort({
    ...git,
    run: (args, opts) => git.run(["--no-replace-objects", ...args], opts),
  });
  const tip = port?.fetchTip();
  if (!port || !tip || (tip.kind !== "at" && tip.kind !== "absent")) return changed;
  const board = tip.kind === "at" ? tip.sha : null;
  if (board !== null && !validClaimSha(board)) return changed;
  const path = sessionDocPath(claims.own);
  const view = openRecordView(port, tip);
  if (!view.ok) return view;
  const registered = view.value.version(path) !== undefined;
  if (original !== undefined && board !== original) {
    if (registered || !original || !validClaimSha(original) || !board ||
      !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", original, board]).ok) return changed;
    if (!onlySessionDeleted(git, original, board, path)) return changed;
  }
  if (registered) {
    const actor = { ref: claims.own, host: claims.holder.host, who: claims.holder.user };
    const doc = readSessionDoc(view.value.doc(path)).doc;
    if (!doc || !canStamp(view.value, actor, new Date(claims.now())) || doc.spec !== request.spec ||
      doc.mode !== "execute" || doc.branch !== request.expected.local?.claim.branch || doc.tree !== basename(dir)) return changed;
  }
  return { ok: true, value: { board, registered } };
}

export function verifyLocalRelease({ request, claims, git }: HandoffContext): Result<true> {
  const owner = request.expected.local?.claim.ref;
  const holder = request.expected.remote?.holder;
  if (!owner || !holder || !sameSession(owner, claims.own) || !sameHolder(holder, claims.holder)) {
    return { ok: false, reason: "handoff owner changed" };
  }
  const dir = claimsDir(git);
  if (!dir.ok) return dir;
  const file = claimFile(dir.value, request.spec, request.phase);
  if (lstatSync(file, { throwIfNoEntry: false }) || lstatSync(file + ".lock", { throwIfNoEntry: false })) {
    return { ok: false, reason: "local claim changed after release" };
  }
  return claims.verifyLease();
}

export function endRegistration(context: HandoffContext, current: Registration, verify: VerifyLease): Result<true> {
  const { git, claims } = context;
  const { board } = current;
  const path = sessionDocPath(claims.own);
  const port = gitRecordPort(git);
  if (!port || !board || !current.registered) return changed;
  const commit = port.commit({ kind: "at", sha: board }, [{ path, text: undefined }], "record: session ended");
  if (!commit.ok) return commit;
  if (!onlySessionDeleted(git, board, commit.value, path)) return changed;
  const held = verify();
  if (!held.ok) return held;
  const result = git.run(["push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no",
    "--force-with-lease=" + RECORD_REF + ":" + board, "origin", commit.value + ":" + RECORD_REF], NETWORK);
  return result.code === 0 && pushOutcome(result, RECORD_REF, "refused").kind === "pushed" ? { ok: true, value: true }
    : { ok: false, reason: "session end refused or unknown, reconcile the handoff before retrying" };
}
