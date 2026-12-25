import { existsSync } from "node:fs";
import { bringCommit } from "../core/bring-commit";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { askRemote } from "../old-files/ask-remote";
import { bringOlder } from "../old-files/claims-and-changes";
import { validateRecordDoc } from "../plan/kinds";
import { pushedCommit, readTickIntent } from "../plan/ops/tick";
import { pushGateOn } from "../plan/push-hold";
import { changePlanners } from "../plan/intents";
import { keepHeldCommit, letGoOfHeldCommits } from "../publish/held-commits";
import { pushCommit } from "../publish/push-commit";
import { gitHistory } from "../record/git-history";
import type { Brought } from "../record/next-group";
import { gitRecordPort } from "../record/ref";
import type { UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";
import { crewId } from "../runtime/identity";
import { lostPhaseOf } from "../sessions/phase-folders";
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
import type { SettlePorts } from "./settle-attempts";
import { gitRemotePort } from "../claims/remote";
import { startHold } from "../plan/release-request";

// Longer than a round of somebody else takes.
const PATIENCE_MS = 30_000;

// How a saved change becomes a commit.
export const sendPlanning: Pick<SendPorts, "planners" | "validate" | "stamp"> = {
  validate: validateRecordDoc,
  planners: { ...changePlanners, tick: (args, actor) => changePlanners.tick?.(withoutWait(args), actor) },
  stamp: ({ facts, madeAt }, view, ops) => facts ? stampOps(view, facts, new Date(madeAt), ops) : [],
};

// What sending needs from Git and from the plans, in one of the project's clones.
export function senderPorts(upkeep: Upkeep, commonDir: string, { runner, asyncRunner }: { runner: Runner; asyncRunner: AsyncRunner }, now: () => number): SendPorts | undefined {
  const git = gitAt(commonDir, runner), record = gitRecordPort(git);
  if (!record) return undefined;
  return {
    ...sendPlanning, hub: upkeep.hub, project: upkeep.project, now,
    history: () => gitHistory(git, record),
    record: {
      push: record.push,
      // Another clone can have read the board last.
      commit: (base, changes, message) => base.kind === "at" && !bringCommit(git, base.sha) ? { ok: false, reason: "the board's newest version can't be read" } : record.commit(base, changes, message),
    },
    bring: (change, view) => bringTicked(change, view, upkeep, runner),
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
    forget: (copy) => forgetCopy(gitAt(commonDir, runner), copy),
    folder(path) {
      if (!existsSync(path)) return undefined;
      const git = gitAt(path, runner);
      return { made: folderId(path), look: () => lookAtFolder(git), whereabouts: (sha, edited) => whereaboutsOf(git, sha, edited), save: (copying) => saveCopy(git, copying), push: (sha, branch, board) => pushCommit(git, sha, branch, pushGateOn(board)) };
    },
  };
}

// The commits of claims need no folder, so any clone can look after them.
export function claimPorts({ hub, project }: Upkeep, commonDir: string, runner: Runner, now: () => number): SettlePorts | undefined {
  const remote = gitRemotePort(gitAt(commonDir, runner));
  return remote && { hub, project, remote, now, mayKeep: ({ claim: { claim } }) => startHold(existsSync(claim.workspace) ? claim.workspace : commonDir, { runner }, { spec: claim.spec, phase: claim.phase, claim: claim.takenFrom ? "take-over" : "new" }) ?? "yes" };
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

// On the board a task says that its commit is still missing only until it is sent.
function withoutWait(args: unknown): unknown {
  const tick = readTickIntent(args);
  if (!tick) return args;
  const { unpushed: _waited, ...sent } = tick;
  return sent;
}

// The commit of a tick goes first, from the clone that made it. One that waits for a release is safe on the remote meanwhile.
function bringTicked({ command, args, commonDir, actor }: UnsentChange, view: RecordView, { hub, project }: Upkeep, runner: Runner): Brought {
  const tick = command === "tick" ? readTickIntent(args) : undefined, commit = tick?.unpushed ? pushedCommit(tick.evidence) : undefined;
  if (!tick || !commit) return { kind: "pushed" };
  if (!existsSync(commonDir)) return { kind: "gone", reason: `the clone with ${commit.sha.slice(0, 7)} is gone` };
  const lost = actor && lostPhaseOf(hub, project, crewId(actor.ref), tick);
  if (lost) return { kind: "gone", reason: lost };
  const git = gitAt(commonDir, runner), stays = whyItStays(git, commit.sha);
  if (stays) return { kind: "gone", reason: `${stays.what}, and it did not leave this computer. ${stays.wayOut}. Then tick it again` };
  const pushed = pushCommit(git, commit.sha, commit.branch, pushGateOn(view));
  if (pushed.kind === "gone") return { kind: "gone", reason: `${pushed.reason}. Tick it again on the new commit` };
  if (pushed.kind === "pushed") letGoOfHeldCommits(git, tick.spec, commit.sha);
  const kept = pushed.kind === "waits" ? keepHeldCommit(git, tick.spec, commit.sha) : undefined;
  return kept && !kept.ok ? { kind: "offline", reason: kept.reason } : pushed;
}
