import type { LiveSession } from "../sessions/live";
import type { Hold } from "./holds";
import type { RunFile } from "./run-state";

export type App = "Claude" | "Codex";

export type OverseerVerdict =
  | { kind: "own" }
  | { kind: "take-over"; from: string; why: "closed" | "parked into this session" }
  | { kind: "other"; id: string; name?: string; idle?: true; problem?: string; unseen?: true; parkedFrom?: string; otherApp?: App };

export function whoseRun(recorded: string | undefined, sessions: readonly LiveSession[], ownId: string | undefined,
  checkout?: string): OverseerVerdict {
  if (!recorded) return { kind: "own" };
  const unknown = (problem: string, unseen?: true): OverseerVerdict => ({ kind: "other", id: recorded, problem, unseen });
  const native = recorded.startsWith("codex-");
  if (ownId && native !== ownId.startsWith("codex-"))
    return { kind: "other", id: recorded, otherApp: native ? "Codex" : "Claude" };
  let holder = sessions.find(s => s.sessionId === recorded);
  if (!holder && recorded === ownId) return { kind: "own" };
  if (!holder && native) return unknown("Codex did not report this controller. Desktop activity is unknown", true);
  if (!holder) return { kind: "take-over", from: recorded, why: "closed" };
  const seen = new Set<string>();
  while (holder.parkedJobId) {
    const prefix: string = holder.parkedJobId;
    const jobs = sessions.filter(s => s.sessionId.startsWith(prefix));
    if (seen.has(prefix) || jobs.length !== 1) return unknown("cannot identify parked successor " + prefix);
    seen.add(prefix);
    holder = jobs[0]!;
  }
  const id = holder.sessionId;
  if (holder.controllerProblem) return unknown(holder.controllerProblem);
  if (checkout && holder.cwd !== checkout) return unknown("controller checkout differs");
  if (id === ownId) return recorded === ownId ? { kind: "own" }
    : { kind: "take-over", from: recorded, why: "parked into this session" };
  return { kind: "other", id, ...(holder.name && { name: holder.name }),
    ...(holder.status === "idle" && { idle: true }), ...(seen.size && { parkedFrom: recorded }) };
}

export function overseerLine(verdict: OverseerVerdict): string {
  if (verdict.kind === "own") return "Overseer: this session";
  if (verdict.kind === "take-over") return `Overseer: ${verdict.from} (${verdict.why})`;
  if (verdict.otherApp) return `Overseer: ${verdict.id} · a ${verdict.otherApp} session`;
  if (verdict.problem) return `Overseer: cannot verify ${verdict.id} · ${verdict.problem}`;
  const state = verdict.idle ? "idle" : "another live";
  const parked = verdict.parkedFrom ? " · parked from " + verdict.parkedFrom : "";
  return `Overseer: ${state} overseer ${verdict.id}${verdict.name ? ` · ${verdict.name}` : ""}${parked}`;
}

export interface AppMove {
  from: App;
  run: RunFile;
  // Everything launched or reserved for the run, ended workers included until they are closed out.
  open: readonly Pick<Hold, "target" | "liveness">[];
  asked: boolean;
}

// Why a crew can't change apps yet, and what to do about it. Only its own app can pause it or close out its workers.
export function appMoveRefusal({ from, run, open, asked }: AppMove): string | undefined {
  const crew = `This crew belongs to a ${from} session`;
  const successor = `in a new ${from} session that takes the crew over`;
  if (run.state === "finished") return `${crew} and is finished. Nothing is left to take over.`;
  if (run.state !== "stood-down" && run.state !== "paused")
    return `${crew} and is running. Next: pause it there, or ${successor} if that one is gone. Then ask again.`;
  if (open.length) {
    const closer = run.handedOff ? successor : `there, or ${successor} if that one is gone`;
    return `${crew} and ${open.map(describeOpen).join(", ")}. Next: once ended, run crew tick --no-launch ${closer}. Then ask again.`;
  }
  if (!asked && !run.handedOff) return `${crew}, which has not handed it off. If the user asked for this takeover, use --replace <observed>.`;
}

function describeOpen({ target, liveness }: AppMove["open"][number]): string {
  const work = `${target.kind === "babysit" ? "PR group" : "phase"} ${target.id} of ${target.spec}`;
  if (liveness.kind === "running") return `${work} is still running`;
  return liveness.kind === "ended" ? `${work} ended but is not closed out` : `${work} may still be running (${liveness.reason})`;
}
