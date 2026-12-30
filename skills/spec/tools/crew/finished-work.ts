import { aboutOf } from "../questions/question-doc";
import type { Closing, Worker } from "./rules/crews";
import { type Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import { parkEntries } from "../core/park";
import { resolveSpec } from "../core/spec-folders";
import { entryTasks } from "../plan/entry-tasks";
import { planWriteProblem, type PlanSource } from "../plan/read-plans";
import type { JoinedPlan } from "../plan/state-source";

// First parent, because a merge of main also brings in commits that are not merges.
export function ownCommits(git: Git, start: string | undefined, end: string | undefined): number | undefined {
  if (!start || !end) return;
  const count = git.out(["rev-list", "--count", "--first-parent", "--no-merges", start + ".." + end]);
  return count.ok && /^\d+$/.test(count.value) ? Number(count.value) : undefined;
}

type FoundInPlan = Pick<Closing, "doneTasks" | "doneSinceLaunch" | "asked">;

// What the plan says of a worker's phase when it ends. None when it can't be read.
export function foundInPlan(plans: PlanSource, projectDir: string, { kind, spec, target: id, madeAt }: Pick<Worker, "kind" | "spec" | "target" | "madeAt">): FoundInPlan | undefined {
  // The files of a spec on the board still have old boxes.
  if (kind !== "execute" || planWriteProblem(projectDir, plans, spec)) return;
  const joined = plans.joined(spec);
  if (joined) return foundOnBoard(joined, id, madeAt);
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return;
  const { phases, inFlight = [] } = plans.state(folder), entry = phases.find(p => p.id === id)?.entry;
  if (entry === undefined) return;
  const parks = inFlight.filter(({ file }) => file === phaseInFlightFile(id)).flatMap(({ text }) => parkEntries(text));
  return { doneTasks: entryTasks(entry).flatMap((task, i) => task.done ? [id + "." + (i + 1)] : []), ...askedSince(madeAt, parks.map(({ parkedAt }) => parkedAt)) };
}

export function foundOnBoard({ phases, questions = [] }: Pick<JoinedPlan, "phases" | "questions">, id: string, madeAt: number): FoundInPlan | undefined {
  const done = phases.find(p => p.id === id)?.tasks.filter(task => task.done);
  if (!done) return;
  const sinceLaunch = done.filter(({ doneAt }) => doneAt !== undefined && Date.parse(doneAt) >= madeAt);
  const asked = questions.filter(({ about }) => aboutOf(about)?.phase === id).map(({ askedAt }) => askedAt);
  return { doneTasks: done.map(task => task.id), doneSinceLaunch: sinceLaunch.map(task => task.id), ...askedSince(madeAt, asked) };
}

function askedSince(madeAt: number, times: readonly string[]): Pick<Closing, "asked"> {
  return times.some((time) => Date.parse(time) >= madeAt) ? { asked: true } : {};
}
