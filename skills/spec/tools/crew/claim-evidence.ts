import type { Claim } from "../claims/claim";
import { openHub } from "../hub/open";
import { isJudgedByClaudesList } from "../runtime/identity";
import type { Liveness } from "../runtime/liveness";
import { mayMissSessions, ownSessionId } from "../sessions/own";
import { cloudSight } from "./cloud-sight";
import { claimantOf } from "./claimant";
import type { CrewDeps } from "./deps";
import { projectCrews, type ProjectCrews } from "./project-crews";
import type { Worker } from "./rules/crews";
import { workerPorts } from "./worker-ports";

export type Claimed = Pick<Claim, "spec" | "phase" | "sessionId" | "workspace">;

// What is known about the sessions behind these claims, by session id. Without the hub nobody can be judged.
export async function claimEvidence(deps: CrewDeps, commonDir: string, claims: readonly Claimed[]): Promise<ReadonlyMap<string, Liveness>> {
  // Claude's list answers for its sessions on this computer, unless who asks may miss some.
  const needsAll = mayMissSessions(ownSessionId(deps.env));
  const asked = claims.filter(({ sessionId }) => needsAll || !isJudgedByClaudesList(sessionId));
  if (!asked.length) return new Map();
  const hub = openHub();
  if (!hub.ok) return new Map();
  try {
    const crews = projectCrews(hub.value, commonDir, deps.runner, () => deps.now().getTime());
    if (!crews.ok) return new Map();
    const { store } = crews.value;
    const { liveness } = workerPorts({ deps, store, sight: cloudSight(hub.value, deps.runner), folderOf: () => undefined, doneTasks: () => undefined });
    return await judgeClaims(crews.value, asked, liveness);
  } finally {
    hub.value.close();
  }
}

export async function judgeClaims({ store, project }: Pick<ProjectCrews, "store" | "project">, claims: readonly Claimed[], liveness: (worker: Worker) => Promise<Liveness>): Promise<Map<string, Liveness>> {
  const rows = store.read().workers;
  const known = new Map<string, Liveness>();
  for (const claim of claims) known.set(claim.sessionId, await liveness(claimantOf(rows, project, claim)));
  return known;
}
