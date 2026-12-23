import { systemAsyncRunner, systemRunner } from "../core/run";
import { openUpkeep } from "./keep-current";
import { sendGroup } from "./send";
import { sendUntilNothingIsLeft } from "./sender";
import { senderPorts } from "./sender-ports";
import type { SenderStart } from "./start-sender";

// The process that sends one project's changes. It ends when none is left.
const { project, mainDir, turn }: SenderStart = JSON.parse(Bun.argv[2] ?? "{}");
const runners = { runner: systemRunner, asyncRunner: systemAsyncRunner };
const upkeep = openUpkeep(mainDir, runners.runner, runners.asyncRunner);
const ports = upkeep.ok ? senderPorts(upkeep.value, mainDir, runners, Date.now) : undefined;
if (ports && ports.project === project)
  await sendUntilNothingIsLeft({ hub: ports.hub, project, pid: process.pid, send: () => sendGroup(ports), now: Date.now, pause: (ms) => Bun.sleep(ms) }, turn);
