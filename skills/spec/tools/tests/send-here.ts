import { change } from "../hub/change";
import { giveBack } from "../hub/lease";
import type { SenderStart } from "../record/sending-turn";
import { openUpkeep } from "../sync/keep-current";
import { sendGroup } from "../sync/send";
import { senderPorts } from "../sync/sender-ports";
import type { Runner } from "../core/run";
import { cannedGh } from "./stub-runner";

// Who sends a clone's changes, in this process and once. The tools start a process for it, which a test must not leave behind.
export async function sendHere({ commonDir, turn }: Pick<SenderStart, "commonDir"> & Partial<SenderStart>, runner: Runner, now: () => number = Date.now): Promise<void> {
  const runners = { runner, asyncRunner: cannedGh({ run: async (argv, options) => runner.run(argv, options) }, [[["gh"], { stdout: "[]" }]]) };
  const upkeep = openUpkeep(commonDir, runners.runner, runners.asyncRunner, now);
  if (!upkeep.ok) return;
  try {
    const ports = senderPorts(upkeep.value, commonDir, runners, now);
    if (ports) await sendGroup(ports);
    if (turn) change(upkeep.value.hub, (db) => (giveBack(db, turn), { ok: true, value: undefined, events: "bookkeeping" }));
  } finally {
    upkeep.value.close();
  }
}
