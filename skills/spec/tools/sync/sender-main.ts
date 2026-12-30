import { systemAsyncRunner, systemRunner } from "../core/run";
import { giveBack } from "./give-back";
import { openUpkeep } from "./keep-current";
import { sendGroup } from "./send";
import { sendUntilNothingIsLeft } from "./sender";
import { sendClaims } from "./send-claims";
import { sendWork } from "./send-work";
import { claimPorts, giveBackPorts, senderPorts, workPorts } from "./sender-ports";
import { processHolder } from "../core/pid-file";
import { waitForTurn } from "./wait-for-turn";
import { settleAttempts } from "./settle-attempts";
import type { SenderStart } from "../record/sending-turn";

// The process that sends one project's changes and unsaved work. It ends when nothing is left.
const { project, commonDir, turn: given }: SenderStart = JSON.parse(Bun.argv[2] ?? "{}");
const runners = { runner: systemRunner, asyncRunner: systemAsyncRunner };
const upkeep = openUpkeep(commonDir, runners.runner, runners.asyncRunner);
const ports = upkeep.ok ? senderPorts(upkeep.value, commonDir, runners, Date.now) : undefined;
const claims = upkeep.ok ? claimPorts(upkeep.value, commonDir, systemRunner, Date.now) : undefined;
const work = upkeep.ok ? workPorts(upkeep.value, commonDir, systemRunner, Date.now) : undefined;
const closings = upkeep.ok ? giveBackPorts(upkeep.value, commonDir, systemRunner, Date.now) : undefined;
const pause = (ms: number) => Bun.sleep(ms);
const turn = given ?? (upkeep.ok ? await waitForTurn({ hub: upkeep.value.hub, project, holder: processHolder(process.pid), now: Date.now, pause }) : undefined);
if (turn && ports && claims && work && closings && ports.project === project)
  await sendUntilNothingIsLeft({ hub: ports.hub, project, pid: process.pid, sendClaims: (goesOn) => sendClaims(claims, goesOn), send: goesOn => sendGroup(ports, goesOn), sendWork: (goesOn) => sendWork(work, goesOn), giveBack: (goesOn) => giveBack(closings, goesOn), settleClaims: () => settleAttempts(claims), now: Date.now, pause }, turn);
