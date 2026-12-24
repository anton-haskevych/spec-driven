import { ago } from "../board/cells";
import type { Env } from "../core/env";
import { gitAt, type Git } from "../core/git";
import { recordPortsOf, type Seamed } from "../core/git-seams";
import { systemRunner, type Runner } from "../core/run";
import { recordReading } from "../record/shared-record";
import type { Validate } from "../record/plan-writes";
import type { UnsentChange } from "../record/unsent";
import { crewId } from "../runtime/identity";
import { openSessions } from "../sessions/open-sessions";
import { boardWriter } from "../sessions/facts";
import { validateRecordDoc } from "../plan/kinds";
import { EXPORT_USAGE, recordExport } from "./record-export";

export const RECORD_USAGE = `record status | ${EXPORT_USAGE.replace("record ", "")}`;

export interface RecordDeps extends Seamed {
  runner: Runner;
  env: Env;
  now: () => Date;
  validate: Validate;
}

export function systemRecordDeps(): RecordDeps {
  return { runner: systemRunner, env: process.env, now: () => new Date(), validate: validateRecordDoc };
}

export async function recordCommand(projectDir: string, args: readonly string[], deps: RecordDeps = systemRecordDeps()): Promise<string> {
  const [action, spec, flag, ...extra] = args;
  const { problem } = boardWriter(deps);
  if (action === "status" && args.length === 1) return `record: ${statusLine(gitAt(projectDir, deps.runner), deps)}`;
  if (action !== "export" || spec === undefined || extra.length || (flag !== undefined && flag !== "--unjoin")) return `usage: ${RECORD_USAGE}`;
  return problem ? `record: ${problem}` : recordExport(projectDir, spec, flag === "--unjoin", deps);
}

function statusLine(git: Git, deps: RecordDeps): string {
  const ports = recordPortsOf(git, deps);
  if (!ports) return "this repo has no origin; the board's record lives there";
  const tip = ports.read.trackingTip(), waiting = ports.changes?.waiting() ?? { ok: true, value: [] }, { ref } = boardWriter(deps);
  return [
    [tip ? `tip ${tip.slice(0, 7)}` : "no record fetched yet", readingPart(git, deps.now()), waiting.ok ? waitingPart(waiting.value) : waiting.reason].join(" · "),
    ...(waiting.ok ? waiting.value.flatMap(problemLine) : []),
    ...ports.changes?.notKept(ref && crewId(ref), openSessions(deps), false) ?? [],
  ].join("\n");
}

function readingPart(git: Git, now: Date): string {
  const reading = recordReading(git, now);
  return reading ? `read ${ago(new Date(now.getTime() - reading.ageMs), now)} ago` : "not read by a session here yet";
}

const waitingPart = ({ length }: readonly UnsentChange[]) => length === 0 ? "everything is sent" : `${length} ${length === 1 ? "change" : "changes"} not sent yet`;

const problemLine = ({ id, command, problem, held }: UnsentChange) => problem === undefined ? [] : [`#${id} ${command} ${held ? "waits" : "is tried again"}: ${problem}`];
