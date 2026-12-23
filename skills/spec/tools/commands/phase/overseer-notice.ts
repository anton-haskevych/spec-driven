import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { crewOn } from "../../crew/project-crews";
import { crewsOf } from "../../crew/read-workers";
import { whoDirects } from "../../crew/who-directs";
import { gitAt, gitCommonDir } from "../../core/git";
import { appendNotice, type PhaseOutcome, type PhaseWriter, type Written } from "../../plan/phase-writer";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../../sessions/live";
import { ownSessionId } from "../../sessions/own";
import { psProcStarts } from "../../sessions/proc-starts";

// The live overseer of a spec when it isn't this session.
export type OverseerOf = (spec: string) => string | undefined;

// Only plan-shape writes, from anyone but the overseer: a worker splitting its own phase reaches the overseer
// too. It never refuses; ticks, notes, parks and deploys pass silently.
export function withOverseerNotice(writer: PhaseWriter, spec: string, overseerOf: OverseerOf): PhaseWriter {
  const noticed = <Request>(write: (request: Request) => Written) => (request: Request): Written => {
    const written = write(request);
    return written instanceof Promise ? written.then((outcome) => withNotice(outcome, spec, overseerOf)) : withNotice(written, spec, overseerOf);
  };
  return {
    ...writer,
    add: noticed((request) => writer.add(request)),
    split: noticed((request) => writer.split(request)),
    move: noticed((request) => writer.move(request)),
    set: noticed((request) => writer.set(request)),
    task: noticed((request) => writer.task(request)),
  };
}

function withNotice(outcome: PhaseOutcome, spec: string, overseerOf: OverseerOf): PhaseOutcome {
  if (outcome.kind !== "landed" && outcome.kind !== "queued") return outcome;
  const overseer = overseerOf(spec);
  return overseer ? appendNotice(outcome, `Notice: ${spec} is overseen by ${overseer}; tell it about this change (SendMessage "${spec} oversee-crew")`) : outcome;
}

// Liveness is read only once a crew is found. whoDirects follows an overseer's tab parked into a new session.
export function overseerNoticeFor(projectDir: string, deps: { runner: Runner; env: Env }, liveSessions: () => Result<LiveSession[]> = () => loadLiveSessions(defaultClaudeHome(), psProcStarts(deps.runner))): OverseerOf {
  return (spec) => {
    const common = gitCommonDir(gitAt(projectDir, deps.runner));
    const crews = common.ok ? crewsOf(common.value) : common;
    const run = common.ok && crews.ok ? crewOn(crews.value, { commonDir: common.value }, spec) : undefined;
    const overseer = run && run.state !== "finished" ? run.overseer : undefined;
    if (overseer === undefined) return undefined;
    const sessions = liveSessions();
    if (!sessions.ok) return undefined;
    const verdict = whoDirects(overseer, sessions.value, ownSessionId(deps.env));
    return verdict.kind === "other" ? verdict.id : undefined;
  };
}
