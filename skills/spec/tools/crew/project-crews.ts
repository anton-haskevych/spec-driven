import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { dirname } from "node:path";
import type { ClaimRow } from "../claims/claim-row";
import { prClaimId } from "../claims/pr-claim";
import { readClaimDocuments } from "../claims/read-documents";
import { gitAt, gitCommonDir, runnerName, stateDirIn, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { crewId } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { loadWorkspaces } from "../workspaces/list";
import type { CrewStore } from "./actions/worker-row";
import { crewStore } from "./crew-store";
import { occupies, type Crews, type CrewRun, type Worker } from "./rules/crews";

// The crews as one command of one clone works with them.
export interface ProjectCrews {
  hub: Hub;
  // All crews of this computer. They share its slots.
  store: CrewStore;
  project: string;
  commonDir: string;
  // Why nobody new may start yet: workers of a version from before the hub still run on this computer.
  heldUp?: string;
  // Set when the crews of this clone are not in the rows, because they are still in the files of that version.
  notMoved?: NotMoved & { lookAgain(): Promise<NotMoved | undefined> };
}

export interface NotMoved {
  why: string;
  // For workers that still run. If not, a command that changes something can move them.
  waits: boolean;
  // Which of those stopped, and go on only when somebody does something.
  standing?: readonly string[];
}

export function projectCrews(hub: Hub, root: string, runner: Runner, now: () => number): Result<ProjectCrews> {
  const common = gitCommonDir(gitAt(root, runner));
  if (!common.ok) return common;
  const project = bookkeeping.rememberClone(hub, cloneAt(common.value, runner));
  if (!project.ok) return project;
  const own: Clone = { commonDir: common.value, project: project.value };
  const name = runnerName(gitAt(root, runner));
  // The files say which session has a claim. Everybody they name works on this computer.
  const me = { person: name.ok ? name.value : "unknown", machine: hostname() };
  return { ok: true, value: { hub, ...own, store: crewStore(hub, () => claimsOnComputer(hub, own).map((claim) => ({ ...claim, ...me })), now) } };
}

export interface CloneFolder { commonDir: string; mainDir: string; origin?: string }

export function cloneAt(commonDir: string, runner: Runner): CloneFolder {
  // Git answers in the common folder as well, also when every checkout of a bare clone lies elsewhere.
  const git = gitAt(commonDir, runner);
  const origin = git.out(["remote", "get-url", "origin"]);
  return { commonDir, mainDir: mainFolder(commonDir, git), ...(origin.ok && { origin: origin.value }) };
}

export function mainFolder(commonDir: string, git: Git): string {
  const trees = loadWorkspaces(git);
  return (trees.ok && trees.value.find(({ isMain }) => isMain)?.path) || dirname(commonDir);
}

interface Clone { commonDir: string; project: string }
type LocalClaim = Omit<ClaimRow, "person" | "machine">;

// Whether a worker still has its claim says whether it still works, so the claims of every project count.
function claimsOnComputer(hub: Hub, own: Clone): LocalClaim[] {
  const clones = valueOf(read(hub, (db) => db.query<Clone, []>("SELECT common_dir AS commonDir, project FROM clones").all()));
  return clones.filter(({ commonDir }) => existsSync(commonDir)).flatMap((clone) => {
    const claims = claimsIn(clone);
    if (claims.ok) return claims.value;
    if (clone.commonDir === own.commonDir) throw Error(claims.reason);
    return claimsByRows(hub, clone);
  });
}

function claimsIn({ commonDir, project }: Clone): Result<LocalClaim[]> {
  const files = readClaimDocuments(stateDirIn(commonDir, "claims"), CLAUDE_CODE_SOURCE);
  return files.ok ? { ok: true, value: files.value.map(({ claim }) => ({
    project, spec: claim.spec, phase: claim.phase, session: crewId(claim.ref), cwd: claim.workspace, takenAt: claim.claimedAt, ...(claim.branch && { branch: claim.branch }),
  })) } : files;
}

// Damage in another project stops nobody here, and none of its workers is given up for it.
function claimsByRows(hub: Hub, { project }: Clone): LocalClaim[] {
  const { workers } = crewStore(hub, () => []).read();
  return workers.filter((worker) => worker.project === project && occupies(worker) && worker.claimedAt !== undefined).flatMap(({ spec, kind, target, session, cwd, claimedAt }) =>
    session && cwd ? [{ project, spec, phase: kind === "execute" ? target : prClaimId(target), session, cwd, takenAt: new Date(claimedAt!).toISOString() }] : []);
}

function valueOf<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

// The crew of this clone on one spec, or on the whole board. A finished one counts only when nothing followed it.
export function crewOn({ runs }: Pick<Crews, "runs">, { commonDir }: Pick<CrewRun, "commonDir">, spec: string | undefined): CrewRun | undefined {
  const here = runs.filter((run) => run.commonDir === commonDir && run.spec === spec);
  return here.find(({ state }) => state !== "finished") ?? here.at(-1);
}

export const workersOfRun = ({ workers }: Pick<Crews, "workers">, { id }: Pick<CrewRun, "id">): Worker[] => workers.filter(({ run }) => run === id);
