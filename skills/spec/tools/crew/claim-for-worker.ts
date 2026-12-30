import { originTip } from "../core/local-commits";
import { readHolder } from "../claims/read-holder";
import { readPlansAt } from "../plan/read-plans";
import { hostname } from "node:os";
import { leaveAttempt } from "../claims/claim-attempts";
import { storeTaken } from "../claims/claim-store";
import { remoteHolderName } from "../claims/holder";
import { gitRemotePort } from "../claims/remote";
import { takeOnRemote } from "../claims/take-claim";
import { defaultBranch } from "../sync/default-branch";
import { gitAt } from "../core/git";
import type { Seamed } from "../core/git-seams";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { Hub } from "../hub/open";
import { startHold } from "../plan/release-request";
import { workHere } from "../sessions/phase-folders";
import type { Worker } from "./rules/crews";

// Takes a phase for a worker that can't do it itself, in the worker's name. Whoever is refused here gives its place back, and
// a claim that was taken all the same goes with the next settling.

interface Claiming { hub: Hub; root: string; deps: Seamed & { runner: Runner; now(): Date } }

const refuse = (reason: string) => ({ ok: false, reason } as const);

export function claimForWorker({ hub, root, deps }: Claiming, { project, spec, target: phase, session, title, cwd, branch }: Worker): Result<void> {
  const git = gitAt(root, deps.runner), remote = gitRemotePort(git), now = () => deps.now().getTime();
  if (!remote) return refuse("this project has no origin");
  if (session === undefined || cwd === undefined) return refuse("it has no folder yet");
  const holder = readHolder(git, hostname());
  const claim = { spec, phase, sessionId: session, sessionName: title, workspace: cwd, ...(branch !== undefined && { branch }), claimedAt: deps.now().toISOString() };
  const plans = readPlansAt(root, deps, deps.now());
  const selected = (plans.published ?? plans).joined(spec);
  const main = !selected && defaultBranch(root, deps.runner);
  const tip = main && originTip(git, main);
  const fileBase = main && tip && tip.ok ? { branch: main, tip: tip.value } : undefined;
  const taken = takeOnRemote({ hub, project, remote, pid: process.pid, now }, { claim, holder });
  switch (taken.kind) {
    case "held": return refuse(`${remoteHolderName(taken.by)} has the phase`);
    case "nothing": return refuse(`the phase could not be claimed (${taken.reason})`);
    // Nobody starts on it, so whoever finds it on origin later removes it.
    case "unknown":
      leaveAttempt(hub, project, taken.sha, false);
      return refuse(`nobody knows whether origin has the claim (${taken.reason})`);
    case "taken": {
      const stored = storeTaken(hub, project, taken.claim, taken.since, taken.isOwn);
      if (!stored.ok || !stored.value) return refuse(stored.ok ? "the phase changed hands meanwhile" : stored.reason);
      // A release is written first and reads the claims then, so one of the two sees the other.
      const held = startHold(root, deps, { spec, phase, claim: "new", selected, fileBase });
      if (held) return refuse(held.reason);
      return workHere(hub, { project, spec, phase, session, folder: cwd, person: holder.user, host: holder.host });
    }
  }
}
