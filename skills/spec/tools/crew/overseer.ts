import type { LiveSession } from "../sessions/live";
import type { Liveness } from "../runtime/liveness";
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

// Whether the one who directs a crew still runs. Both apps can read Claude's list, and nobody can tell for Codex Desktop.
export function overseerLiveness(recorded: string, sessions: readonly LiveSession[], own: string): Liveness {
  const seen = whoseRun(recorded, sessions, own);
  const verdict = seen.kind === "other" && seen.otherApp ? whoseRun(recorded, sessions, undefined) : seen;
  if (verdict.kind === "take-over") return { kind: "ended", proof: "not-running" };
  return verdict.kind === "other" && verdict.problem ? { kind: "unknown", reason: verdict.problem } : { kind: "running" };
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
  // Everything launched or reserved for the run. Whoever takes it over closes the ended ones, on either host.
  open: readonly Pick<Hold, "target" | "liveness">[];
  asked: boolean;
}

// Why a crew can't change apps yet, and what to do about it. Only its own app can pause it.
export function appMoveRefusal({ from, run, open, asked }: AppMove): string | undefined {
  const crew = `This crew belongs to a ${from} session`;
  const successor = `in a new ${from} session that takes the crew over`;
  if (run.state === "finished") return `${crew} and is finished. Nothing is left to take over.`;
  if (run.state !== "stood-down" && run.state !== "paused")
    return `${crew} and is running. Next: pause it there, or ${successor} if that one is gone. Then ask again.`;
  const working = open.filter(({ liveness }) => liveness.kind !== "ended");
  if (working.length) return `${crew} and ${working.map(describeOpen).join(", ")}. Next: ask again once it has ended.`;
  if (!asked && !run.handedOff) return `${crew}, which has not handed it off. If the user asked for this takeover, use --replace <observed>.`;
}

function describeOpen({ target, liveness }: AppMove["open"][number]): string {
  const work = `${target.kind === "babysit" ? "PR group" : "phase"} ${target.id} of ${target.spec}`;
  return work + (liveness.kind === "unknown" ? ` may still be running (${liveness.reason})` : " is still running");
}
