import { change } from "../hub/change";
import { giveBack as giveLeaseBack } from "../hub/lease";
import type { SenderStart } from "../record/sending-turn";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { openUpkeep } from "../sync/keep-current";
import { sendGroup } from "../sync/send";
import { sendWork } from "../sync/send-work";
import { giveBack } from "../sync/give-back";
import { sendClaims } from "../sync/send-claims";
import { settleAttempts } from "../sync/settle-attempts";
import { claimPorts, giveBackPorts, senderPorts, workPorts } from "../sync/sender-ports";
import type { Runner } from "../core/run";
import { cannedGh } from "./stub-runner";

export const runnersOf = (runner: Runner) => ({ runner, asyncRunner: cannedGh({ run: async (argv, options) => runner.run(argv, options) }, [[["gh"], { stdout: "[]" }]]) });

// The look at the remote that every command begins with.
export const lookHere = (dir: string, runner: Runner) => bringUpToDate(dir, runnersOf(runner), { every: 0 });

// Who sends a clone's changes, in this process and once. The tools start a process for it, which a test must not leave behind.
export async function sendHere({ commonDir }: Pick<SenderStart, "commonDir"> & Partial<SenderStart>, runner: Runner, now: () => number = Date.now): Promise<void> {
  const runners = runnersOf(runner);
  const upkeep = openUpkeep(commonDir, runners.runner, runners.asyncRunner, now);
  if (!upkeep.ok) return;
  try {
    const ports = senderPorts(upkeep.value, commonDir, runners, now);
    const claims = claimPorts(upkeep.value, commonDir, runner, now), closings = giveBackPorts(upkeep.value, commonDir, runner, now);
    if (claims) sendClaims(claims, () => true);
    if (ports) await sendGroup(ports);
    if (claims) settleAttempts(claims);
    await sendWork(workPorts(upkeep.value, commonDir, runner, now), () => true);
    if (closings) await giveBack(closings, () => true);
    // Also a turn that the tools took for a process they don't start in a test.
    change(upkeep.value.hub, (db) => {
      for (const { epoch, name } of db.query<{ epoch: number; name: string }, [string]>("SELECT epoch, name FROM leases WHERE name = ?").all(`send ${upkeep.value.project}`)) giveLeaseBack(db, { name, epoch, holder: "" });
      return { ok: true, value: undefined, events: "bookkeeping" };
    });
  } finally {
    upkeep.value.close();
  }
}

// For commands that save: what they saved is sent before they answer.
export const sendsHere = (runner: Runner) => ({ startSender: (start: SenderStart) => sendHere(start, runner) });
