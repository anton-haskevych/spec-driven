import { dirname } from "node:path";
import { originUrl, gitAt, gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import type { Hub } from "../hub/open";
import { loadWorkspaces } from "../workspaces/list";
import type { CrewStore } from "./actions/worker-row";
import { crewStore } from "./crew-store";
import type { Crews, CrewRun, Worker } from "./rules/crews";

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
  return { ok: true, value: { hub, commonDir: common.value, project: project.value, store: crewStore(hub, now) } };
}

export interface CloneFolder { commonDir: string; mainDir: string; origin?: string }

export function cloneAt(commonDir: string, runner: Runner): CloneFolder {
  // Git answers in the common folder as well, also when every checkout of a bare clone lies elsewhere.
  const git = gitAt(commonDir, runner);
  const origin = originUrl(git);
  return { commonDir, mainDir: mainFolder(commonDir, git), ...(origin.ok && { origin: origin.value }) };
}

export function mainFolder(commonDir: string, git: Git): string {
  const trees = loadWorkspaces(git);
  return (trees.ok && trees.value.find(({ isMain }) => isMain)?.path) || dirname(commonDir);
}

// The crew of this clone on one spec, or on the whole board. A finished one counts only when nothing followed it.
export function crewOn({ runs }: Pick<Crews, "runs">, { commonDir }: Pick<CrewRun, "commonDir">, spec: string | undefined): CrewRun | undefined {
  const here = runs.filter((run) => run.commonDir === commonDir && run.spec === spec);
  return here.find(({ state }) => state !== "finished") ?? here.at(-1);
}

// Whose work this spec is: its own crew's, also when nobody said so, else the whole board's.
export function crewFor(rows: Pick<Crews, "runs">, clone: Pick<CrewRun, "commonDir">, spec: string): CrewRun | undefined {
  const own = crewOn(rows, clone, spec);
  return own && own.state !== "finished" ? own : crewOn(rows, clone, undefined);
}

export const workersOfRun = ({ workers }: Pick<Crews, "workers">, { id }: Pick<CrewRun, "id">): Worker[] => workers.filter(({ run }) => run === id);
