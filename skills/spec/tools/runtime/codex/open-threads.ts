import type { Result } from "../../core/result";
import type { LiveSession } from "../../sessions/live";
import { crewId } from "../identity";
import { LOCAL_CODEX, type RuntimeSession } from "../sessions";
import type { ProbeRpc } from "./probe-rpc";
import { scanLoaded } from "./scan";

export function liveSession({ ref, cwd, name, status, changedAt, changedFrom, parent, nonRoot, attention }: RuntimeSession): LiveSession {
  const problem = parent || nonRoot ? "not a root thread" : attention === "error" ? "thread error" : undefined;
  return { ...(problem && { controllerProblem: problem }), sessionId: crewId(ref), cwd, ...(name && { name }), status, updatedAt: new Date(changedAt), updatedFrom: changedFrom };
}

// Those the daemon has loaded. Codex Desktop runs its own server, so its threads are missing.
export async function openThreads(rpc: ProbeRpc): Promise<Result<LiveSession[]>> {
  const { snapshot, reason } = await scanLoaded(rpc, LOCAL_CODEX, new Date().toISOString());
  return reason === undefined ? { ok: true, value: snapshot.sessions.map(liveSession) } : { ok: false, reason };
}
