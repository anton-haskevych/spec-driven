import { gitAt } from "../../core/git";
import { checkoutProblem } from "../../crew/required-code";
import type { LaunchObjection } from "../../crew/actions/launch-cloud";
import { atWorkNow } from "../../crew/at-work";
import type { StartFacts } from "../../crew/start-evidence";
import type { UnsentChange } from "../../record/unsent";
import type { CrewDeps } from "../../crew/deps";
import { factsOf } from "../../crew/crew-facts";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { askingCrew } from "./asking-crew";
import type { startCheck } from "./start-check";
import type { ObserveBoard } from "./tick-world";

interface Look {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  observe: ObserveBoard;
  check: ReturnType<typeof startCheck>;
  // Only for a worker without a first look.
  unsent?: readonly UnsentChange[];
  remember?: (facts: StartFacts) => void;
}

// Another session may have changed the board while the worker's folder was made. Undefined: it may start.
export async function secondLook({ root, crews, deps, observe, check, remember, unsent = [] }: Look, worker: Worker): Promise<LaunchObjection | undefined> {
  const { run = "", cwd } = worker;
  const board = await observe({ after: deps.now().getTime(), spec: worker.spec, readNow: "all" }), now = crews.store.read();
  // Its own row says already what it is sent for.
  const others = now.workers.filter(({ id, project }) => id !== worker.id && project === worker.project);
  const answer = check(board, askingCrew(factsOf(crews, run, { ...now, workers: others })), unsent, cwd);
  if (typeof answer === "string" || "kind" in answer) return answer;
  const selection = answer.decide(atWorkNow({ workers: others, seen: new Map(), world: answer.world, specs: [worker.spec], root, runner: deps.runner }));
  if (typeof selection === "string") return selection;
  const { branch, tree } = selection;
  if (!cwd || branch !== worker.branch || (tree && tree !== cwd)) return `expected ${branch}${tree ? ` in ${tree}` : ""} but placed ${worker.branch} in ${cwd}`;
  remember?.(selection.facts);
  const original = worker.claimedAt === undefined ? worker.launch?.head : undefined;
  if (!worker.cloud && (original || selection.facts.producers.some(p => p.merges)))
    return checkoutProblem(gitAt(cwd, deps.runner), branch, selection.facts, original);
}
