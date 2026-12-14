import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import type { PickupConfirmation } from "../../commands/managed-pickup";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import type { SyncRequest } from "../../commands/managed-sync";
import { isRecord } from "../../core/frontmatter";
import { gitAt, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { syncCheckout } from "../../publish/managed-sync";
import { RECORD_REF } from "../../record/layout";
import type { RecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { entryTips } from "./managed-entry-claim";
import { checkEntryBoard, entryFile, pendingIntent, readEntry, successFile, type EntryOperation, type Intent } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";

const changed = { ok: false, reason: "sync evidence changed, reconcile this session and its claim before editing" } as const;

export function beginSync(
  cwd: string, op: EntryOperation, syncPin: PickupConfirmation, deps: OwnershipDeps, view?: RecordView,
): Promise<Result<Intent>> {
  return withWorkspaceLease<Intent>(cwd, deps.runner, async (verify) => {
    const writer = deps.verifyWriter(verify);
    if (!writer.ok) return writer;
    const git = gitAt(cwd, deps.runner);
    const { target, generation, orientationTurn } = op;
    const { own, holder } = deps;
    const path = entryFile(git, own, target);
    if (!path.ok) return path;
    const file = path.value;
    const previous = readEntry(file);
    const expected = { schema: 1, own, holder, cwd, generation, target, stage: "orientation", confirmation: null, syncPin,
      ...(orientationTurn !== undefined && { orientationTurn }) };
    if (!previous || !isDeepStrictEqual(parseJson(previous), expected) || readEntry(successFile(file)) !== undefined) return changed;
    const inferred = activeOrientation();
    if (inferred && (!await inferred.current() || !deps.verifyWriter(verify).ok)) return changed;
    const board = checkEntryBoard(git, target.spec, view);
    if (!board.ok) return board;
    const text = JSON.stringify({ ...expected, stage: "sync" });
    if (!verify().ok || !changeIfUnchanged(file, previous, text)) return changed;
    return { ok: true, value: { file, text } };
  });
}

function published(git: Git, pin: PickupConfirmation, request: SyncRequest): boolean {
  const ref = "refs/heads/" + pin.branch;
  const refs = ["ref: refs/heads/" + pin.defaultBranch + "\tHEAD", pin.main + "\tHEAD", request.head + "\t" + ref];
  if (pin.recordHead) refs.push(pin.recordHead + "\t" + RECORD_REF);
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", ref, RECORD_REF], NETWORK);
  return listed.ok && isDeepStrictEqual(refs.sort(), listed.value.split("\n").sort()) && syncCheckout(git, pin.cwd, request);
}

export function pinnedClaims(
  deps: OwnershipDeps, pin: PickupConfirmation, intent: Intent, view?: RecordView, release?: SyncRequest,
): OwnershipDeps {
  const git = gitAt(pin.cwd, deps.runner);
  const sameActor = () => isDeepStrictEqual(pin.own, deps.own) && isDeepStrictEqual(pin.holder, deps.holder);
  return {
    ...deps,
    verifyWriter(verify) {
      const writer = deps.verifyWriter(verify);
      if (!writer.ok) return writer;
      if (release && !published(git, pin, release)) return changed;
      if (!sameActor() || !pendingIntent(intent) || readEntry(successFile(intent.file)) !== undefined) return changed;
      return checkEntryBoard(git, pin.spec, view);
    },
    async read() {
      const read = await deps.read();
      if (!read.ok) return read;
      const inputs = read.value;
      const { main, record } = entryTips(inputs);
      if (!sameActor() || inputs.currentPath !== pin.cwd || inputs.base.branch !== pin.defaultBranch
        || main !== pin.main || record !== pin.recordHead) return changed;
      if (release) {
        const current = inputs.worktrees.filter((tree) => tree.path === pin.cwd || tree.branch === pin.branch);
        const tree = current[0];
        if (current.length !== 1 || !tree || tree.path !== pin.cwd || tree.branch !== pin.branch || tree.head !== release.head
          || tree.detached || tree.locked || tree.prunable) return changed;
        const remote = inputs.remoteDocuments?.find(({ document: { claim } }) => claim.spec === pin.spec && claim.phase === pin.phase);
        if (remote && !isDeepStrictEqual(remote, release.expected.remote)) return changed;
      }
      return read;
    },
  };
}

export function finishSync(cwd: string, intent: Intent, target: PickupTarget, deps: OwnershipDeps): Promise<Result<true>> {
  return withWorkspaceLease<true>(cwd, deps.runner, async (verify) => {
    const writer = deps.verifyWriter(verify);
    if (!writer.ok) return writer;
    const saved = parseJson(intent.text);
    if (!isRecord(saved) || saved.stage !== "sync") return changed;
    const { syncPin, ...identity } = saved;
    const text = JSON.stringify({ ...identity, target, stage: "orientation", confirmation: null });
    return verify().ok && changeIfUnchanged(intent.file, intent.text, text) ? writer : changed;
  });
}
