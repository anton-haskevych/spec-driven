import { publishedSpecs, recheckPublished } from "./published-specs";
import { cardDependency, coverageDelivery } from "../cards/delivery";
import { existsSync } from "node:fs";
import { bringCommit } from "../core/bring-commit";
import { resolveSpec } from "../core/spec-folders";
import { planSourceOf } from "../plan/read-plans";
import { afterMergeOf } from "../pr/after-merge";
import { provenIn } from "../core/contains-commit";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { askRemote } from "../old-files/ask-remote";
import { bringOlder } from "../old-files/claims-and-changes";
import { validateRecordDoc } from "../plan/kinds";
import { pushGateOn } from "../plan/push-hold";
import { deliveryPlanners } from "../plan/intents";
import { keepHeldCommit, letGoOfHeldCommits } from "../publish/held-commits";
import { pushCommit } from "../publish/push-commit";
import { gitHistory } from "../record/git-history";
import type { Brought } from "../record/next-group";
import { gitRecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { bringTickCommit, type PendingCommit } from "./tick-commit";
import { stampOps } from "../sessions/stamp";
import type { Upkeep } from "./keep-current";
import { folderId } from "../workspaces/folder-id";
import { whereaboutsOf } from "./left-copies";
import { processHolder } from "../core/pid-file";
import { sessionRefOf } from "../sessions/own";
import { endPlan } from "../sessions/stamp";
import { writeRecord } from "../record/write";
import type { GiveBackPorts } from "./give-back";
import { commitsToSend, whyItStays } from "./outgoing-commits";
import { forgetCopy, lookAtFolder, saveCopy } from "./saved-edits";
import type { SendPorts } from "./send";
import type { WorkPorts } from "./send-work";
import type { ClaimPorts } from "./send-claims";
import type { SettlePorts } from "./settle-attempts";
import { gitRemotePort } from "../claims/remote";
import { startHold } from "../plan/release-request";

// Longer than a round of somebody else takes.
const PATIENCE_MS = 30_000;

// How a saved change becomes a commit.
export const sendPlanning: Pick<SendPorts, "planners" | "validate" | "stamp" | "complete" | "dependency"> = {
  complete: coverageDelivery(() => undefined),
  dependency: cardDependency,
  validate: validateRecordDoc,
  planners: deliveryPlanners,
  stamp: ({ facts, madeAt }, view, ops) => facts ? stampOps(view, facts, new Date(madeAt), ops) : [],
};

// What sending needs from Git and from the plans, in one of the project's clones.
export function senderPorts(upkeep: Upkeep, commonDir: string, { runner, asyncRunner }: { runner: Runner; asyncRunner: AsyncRunner }, now: () => number): SendPorts | undefined {
  const git = gitAt(commonDir, runner), record = gitRecordPort(git);
  if (!record) return undefined;
  return {
    ...sendPlanning, complete: coverageDelivery(publishedSpecs(git, upkeep)), hub: upkeep.hub, project: upkeep.project, now,
    recheck: recheckPublished(git, upkeep, record, now),
    history: () => gitHistory(git, record),
    record: {
      push: record.push,
      // Another clone can have read the board last.
      commit: (base, changes, message) => base.kind === "at" && !bringCommit(git, base.sha) ? { ok: false, reason: "the board's newest version can't be read" } : record.commit(base, changes, message),
    },
    bring: (change, view) => bringTickCommit(upkeep.hub, upkeep.project, change, (commit) => bringTicked(change.commonDir, commit, view, runner)),
    bringOlder: (commonDirs) => bringOlder({ hub: upkeep.hub, runner, ask: askRemote(runner, asyncRunner), planning: sendPlanning }, upkeep.project, commonDirs),
    refresh: () => refreshNow(upkeep, now),
  };
}

async function refreshNow(upkeep: Upkeep, now: () => number): Promise<string | undefined> {
  if (await upkeep.refresh({ every: 0, after: now() - 1, patience: PATIENCE_MS })) return undefined;
  const { value } = { value: undefined, ...upkeep.freshness() };
  return value?.problem?.text ?? "the remote could not be read";
}

// What bringing unsaved work needs from Git. Each folder is read where it is.
export function workPorts(upkeep: Upkeep, commonDir: string, runner: Runner, now: () => number): WorkPorts {
  return {
    hub: upkeep.hub, project: upkeep.project, now, refresh: () => refreshNow(upkeep, now),
    afterMerge({ folder, spec, phase }, branch, view) {
      const found = resolveSpec(folder, spec);
      return typeof found === "string" ? { kind: "over" } : afterMergeOf(gitAt(folder, runner), planSourceOf({ kind: "read", view, live: true }), found, phase, branch);
    },
    forget: (copy) => forgetCopy(gitAt(commonDir, runner), copy),
    folder(path) {
      if (!existsSync(path)) return undefined;
      const git = gitAt(path, runner);
      return { made: folderId(path), look: () => lookAtFolder(git), whereabouts: (sha, edited) => whereaboutsOf(git, sha, edited), save: (copying) => saveCopy(git, copying), contains: (tip, commit) => provenIn(git, tip, commit), push: (sha, branch, board) => pushCommit(git, sha, branch, pushGateOn(board)) };
    },
  };
}

// Claims need no folder, so any clone can send them and look after them.
export function claimPorts({ hub, project }: Upkeep, commonDir: string, runner: Runner, now: () => number): (SettlePorts & ClaimPorts) | undefined {
  const remote = gitRemotePort(gitAt(commonDir, runner));
  return remote && { hub, project, remote, now, mayKeep: (claim) => startHold(existsSync(claim.workspace) ? claim.workspace : commonDir, { runner }, { spec: claim.spec, phase: claim.phase, claim: claim.takenFrom ? "take-over" : "new" }) ?? "yes" };
}

// The document of a session that wrote again since is a newer one, and stays.
export function giveBackPorts({ hub, project }: Upkeep, commonDir: string, runner: Runner, now: () => number): GiveBackPorts | undefined {
  const git = gitAt(commonDir, runner), remote = gitRemotePort(git), record = gitRecordPort(git);
  return remote && record && {
    hub, project, now, remote, by: processHolder(process.pid),
    isOnOrigin(clone, sha) { const left = existsSync(clone) ? commitsToSend(gitAt(clone, runner), sha) : undefined; return left?.ok === true && left.value === 0; },
    async endSession({ session, person, host, askedAt }) {
      const ended = await writeRecord(record, endPlan({ ref: sessionRefOf(session), host, who: person }, new Date(askedAt)), { validate: validateRecordDoc });
      return ended.kind === "offline" || ended.kind === "failed" ? ended.reason : undefined;
    },
  };
}

// The commit of a tick goes first, from the clone that made it. One that waits for a release is safe on the remote meanwhile.
function bringTicked(commonDir: string, commit: PendingCommit, view: RecordView, runner: Runner): Brought {
  if (!existsSync(commonDir)) return { kind: "gone", reason: `the clone with ${commit.sha.slice(0, 7)} is gone` };
  const git = gitAt(commonDir, runner), stays = whyItStays(git, commit.sha);
  if (stays) return { kind: "gone", reason: `${stays.what}, and it did not leave this computer. ${stays.wayOut}. Then tick it again` };
  const pushed = pushCommit(git, commit.sha, commit.branch, pushGateOn(view));
  if (pushed.kind === "gone") return { kind: "gone", reason: `${pushed.reason}. Tick it again on the new commit` };
  if (pushed.kind === "pushed") letGoOfHeldCommits(git, commit.spec, commit.sha);
  const kept = pushed.kind === "waits" ? keepHeldCommit(git, commit.spec, commit.sha) : undefined;
  return kept && !kept.ok ? { kind: "offline", reason: kept.reason } : pushed;
}
