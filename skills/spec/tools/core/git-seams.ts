import type { RecordHistory } from "../record/confirmed";
import type { Git } from "./git";
import { changesHere, type ChangesHere, type ChangesPlace } from "../record/changes-here";
import { recordReadPortOn, type RecordReadPort } from "../record/read";
import { gitRecordPort, type RecordPort } from "../record/ref";
import { startSender } from "../sync/start-sender";

export interface RecordPorts {
  port: RecordPort;
  history?: RecordHistory;
  read: RecordReadPort;
  // Undefined where Git can't say which clone this is.
  changes: ChangesHere | undefined;
}

type StartSender = ChangesPlace["start"];

// Every git adapter a command test may swap for a fake. A command takes `seams?` on its deps and reads it
// through seamsOf, so production callers pass nothing and get git.
export interface GitSeams {
  recordPorts(git: Git, start: StartSender): RecordPorts | undefined;
  startSender: StartSender;
}

export interface Seamed {
  seams?: Partial<GitSeams>;
}

export const systemGitSeams: GitSeams = {
  startSender,
  recordPorts(git, start) {
    const port = gitRecordPort(git);
    if (!port) return undefined;
    let changes: ChangesHere | undefined;
    // Most commands only read.
    return { port, read: recordReadPortOn(git, port), get changes() { return changes ??= changesHere(git, start); } };
  },
};

export function seamsOf(deps: Seamed): GitSeams {
  return { ...systemGitSeams, ...deps.seams };
}

// Ports only: a command that needs the default branch keeps its own lookup, in its own order.
export function recordPortsOf(git: Git, deps: Seamed): RecordPorts | undefined {
  const { recordPorts, startSender: start } = seamsOf(deps);
  return recordPorts(git, start);
}
