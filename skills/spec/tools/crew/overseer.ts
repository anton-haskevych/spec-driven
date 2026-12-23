import type { LiveSession } from "../sessions/live";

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
