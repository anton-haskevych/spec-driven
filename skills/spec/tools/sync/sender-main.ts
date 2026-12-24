import { systemAsyncRunner, systemRunner } from "../core/run";
import { openUpkeep } from "./keep-current";
import { sendGroup } from "./send";
import { sendUntilNothingIsLeft } from "./sender";
import { sendWork } from "./send-work";
import { claimPorts, senderPorts, workPorts } from "./sender-ports";
import { settleAttempts } from "./settle-attempts";
import type { SenderStart } from "../record/sending-turn";

// The process that sends one project's changes and unsaved work. It ends when nothing is left.
const { project, commonDir, turn }: SenderStart = JSON.parse(Bun.argv[2] ?? "{}");
const runners = { runner: systemRunner, asyncRunner: systemAsyncRunner };
const upkeep = openUpkeep(commonDir, runners.runner, runners.asyncRunner);
const ports = upkeep.ok ? senderPorts(upkeep.value, commonDir, runners, Date.now) : undefined;
const claims = upkeep.ok ? claimPorts(upkeep.value, commonDir, systemRunner, Date.now) : undefined;
const work = upkeep.ok ? workPorts(upkeep.value, commonDir, systemRunner, Date.now) : undefined;
if (ports && claims && work && ports.project === project)
  await sendUntilNothingIsLeft({ hub: ports.hub, project, pid: process.pid, send: () => sendGroup(ports), sendWork: (goesOn) => sendWork(work, goesOn), settleClaims: () => settleAttempts(claims), now: Date.now, pause: (ms) => Bun.sleep(ms) }, turn);
