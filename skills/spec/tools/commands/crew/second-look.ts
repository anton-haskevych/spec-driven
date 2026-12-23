import { atWorkNow } from "../../crew/at-work";
import type { CrewDeps } from "../../crew/deps";
import { factsOf } from "../../crew/crew-facts";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { EditInProgress } from "../../workspaces/edit-marker";
import { askingCrew } from "./asking-crew";
import type { startCheck } from "./start-check";
import type { ObserveBoard } from "./targeted-launch";

interface Look {
  root: string;
  crews: ProjectCrews;
  deps: CrewDeps;
  observe: ObserveBoard;
  check: ReturnType<typeof startCheck>;
}

// Another session may have changed the board while the worker's folder was made. Undefined: it may start.
export async function secondLook({ root, crews, deps, observe, check }: Look, worker: Worker): Promise<string | EditInProgress | undefined> {
  const { run = "", cwd } = worker;
  const answer = check(await observe(), askingCrew(factsOf(crews, run)), cwd);
  if (typeof answer === "string") return answer;
  const others = crews.store.read().workers.filter(({ id, project }) => id !== worker.id && project === worker.project);
  const selection = answer.decide(atWorkNow({ workers: others, seen: new Map(), world: answer.world, specs: [worker.spec], root, runner: deps.runner }));
  if (typeof selection === "string" || selection instanceof EditInProgress) return selection;
  const { branch, tree } = selection;
  return branch === worker.branch && (!tree || tree === cwd) ? undefined : `expected ${branch}${tree ? ` in ${tree}` : ""} but placed ${worker.branch} in ${cwd}`;
}
