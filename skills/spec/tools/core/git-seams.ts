import type { RecordHistory } from "../record/confirmed";
import type { Git } from "./git";
import type { ChangesHere, ChangesPlace } from "../record/changes-here";
import { gitRecordReadPort, type RecordReadPort } from "../record/read";
import type { RecordPort } from "../record/ref";

export interface RecordPorts {
  port: RecordPort;
  history?: RecordHistory;
  read: RecordReadPort;
  // Undefined where Git can't say which clone this is.
  changes: ChangesHere | undefined;
}

type StartSender = ChangesPlace["start"];

export interface GitSeams {
  recordPorts(git: Git): RecordPorts | undefined;
  startSender: StartSender;
}

export interface Seamed {
  seams?: Partial<GitSeams>;
}

export function recordReaderOf(git: Git, { seams }: Seamed): RecordReadPort | undefined {
  return seams?.recordPorts ? seams.recordPorts(git)?.read : gitRecordReadPort(git);
}
