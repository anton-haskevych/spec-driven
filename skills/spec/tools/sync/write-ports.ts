import type { Git } from "../core/git";
import type { GitSeams, RecordPorts, Seamed } from "../core/git-seams";
import { changesHere } from "../record/changes-here";
import { recordReadPortOn } from "../record/read";
import { gitRecordPort } from "../record/ref";
import { startSender } from "./start-sender";
import { onDemand } from "../core/on-demand";

export function senderOf({ seams }: Seamed): GitSeams["startSender"] {
  return seams?.startSender ?? startSender;
}

export function recordPortsOf(git: Git, deps: Seamed): RecordPorts | undefined {
  if (deps.seams?.recordPorts) return deps.seams.recordPorts(git);
  const port = gitRecordPort(git);
  if (!port) return;
  const changes = onDemand(() => changesHere(git, senderOf(deps)));
  return { port, read: recordReadPortOn(git, port), get changes() { return changes(); } };
}
