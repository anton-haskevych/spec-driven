import type { Git } from "../../core/git";
import { captureShutdown } from "./worker-shutdown";
import type { ProjectCrews } from "../../crew/project-crews";
import { prClaimId } from "../../claims/pr-claim";
import { isSession, occupies, type Worker } from "../../crew/rules/crews";
import { isTheirs } from "../../crew/rules/entering";
import { workerRow } from "../../crew/actions/worker-row";
import { betweenWrites } from "../../workspaces/admission";
import type { Workspace } from "../../workspaces/list";
import { crewId } from "../identity";
import type { SessionRef } from "../sessions";
import type { crewRequest } from "./crew-request";
import type { Turn } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";

// The row a crew sent a Codex worker with, and what its session may do by it.

export type Placed = Worker & { cwd: string };

const wasSentHere = (worker: Worker, cwd: string): worker is Placed => worker.run !== undefined && worker.cwd === cwd;
const isMine = (worker: Worker, own: SessionRef) => isSession(worker, crewId(own)) || worker.thread === own.id;

// A folder a crew sent somebody to is that worker's, and an assigned worker does nothing else.
export const isAssigned = (workers: readonly Worker[], own: SessionRef, cwd: string): boolean =>
  workers.some((worker) => occupies(worker) && worker.run !== undefined && (worker.cwd === cwd || isMine(worker, own)));

// Its place, when it was given up and somebody resumed it.
export const leftRow = (workers: readonly Worker[], own: SessionRef, cwd: string): Worker | undefined =>
  isAssigned(workers, own, cwd) ? undefined : workers.findLast((worker) => wasSentHere(worker, cwd) && isMine(worker, own));

export interface Here {
  own: SessionRef;
  cwd: string;
  git: Git;
  tree: Pick<Workspace, "branch" | "head">;
}

// Its row, when this command is what it was sent for. An older plugin may only finish what it began.
export function rowFor({ mode, spec, target, hold, revision }: ReturnType<typeof crewRequest>, workers: readonly Worker[], { own, cwd, git, tree }: Here, handoff: boolean): Placed | undefined {
  const row = workers.find((worker): worker is Placed => occupies(worker) && wasSentHere(worker, cwd) && isTheirs(worker, { session: crewId(own), host: "codex", cwd }));
  if (!row) return undefined;
  const { launch = {}, branch, kind } = row;
  const isWork = kind === mode && row.spec === spec && row.target === target && !!launch.hold === hold;
  const isKnownPlugin = handoff || kind === "babysit" || launch.revision === revision;
  const isOnBranch = branch === tree.branch && launch.head !== undefined
    && (launch.head === tree.head || git.out(["merge-base", "--is-ancestor", launch.head, tree.head]).ok);
  return isWork && isKnownPlugin && isOnBranch ? row : undefined;
}

// Whether its session has the claim on its work, and whether nobody has one there any more.
export function claimsOn({ store, project }: Pick<ProjectCrews, "store" | "project">, { spec, kind, target, cwd, session }: Placed) {
  const id = (kind === "execute" ? target : prClaimId(target)).toLowerCase();
  const claims = store.read().claims.filter((claim) => claim.project === project);
  const isOnIt = (claim: (typeof claims)[number]) => claim.spec === spec && claim.phase.toLowerCase() === id;
  return {
    isHeld: claims.some((claim) => isOnIt(claim) && claim.cwd === cwd && isSession({ session }, claim.session)),
    isFree: !claims.some((claim) => isOnIt(claim) || claim.cwd === cwd),
  };
}

// Its hand-off ends the session. What its helpers look like now proves later that nothing of it still runs.
export async function saveShutdown({ store }: Pick<ProjectCrews, "store">, own: SessionRef, { id, cwd }: Placed, { id: turn }: Pick<Turn, "id">, rpc: ProbeRpc): Promise<void> {
  // An interrupted hand-off still has its whole last turn to look at.
  const shutdown = await betweenWrites(() => captureShutdown({ worker: { id: own.id, cwd, turn, launchKey: id }, signal: AbortSignal.timeout(10_000),
    read: ({ method, ...params }) => rpc.request(method, params) }).catch(() => undefined));
  const row = workerRow(store, crewId(own), id), now = row.read();
  if (shutdown && now) row.save(now, { ...now, shutdown });
}
