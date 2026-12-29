import type { CrewDeps } from "../../crew/deps";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { onTheBoardsCrew } from "../../crew/rules/starting";
import { strangerRefusal } from "../../crew/rules/takeover";
import { direction } from "../../crew/direction";
import { readPlansAt } from "../../plan/read-plans";
import { ownSessionId } from "../../sessions/own";

// `crew direct`: what an overseer may change about a phase that is not its own. Before a crew starts it may correct the
// plan the same way.

export const DIRECT_USAGE = "crew direct [--spec <spec>] <plan | ship | spec-status | question answer … [--their-words] | phase …>";

type Execute = (command: string[]) => Promise<string>;

export async function directWork(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, execute: Execute): Promise<string> {
  const given = direction(args);
  if (!given) return `usage: ${DIRECT_USAGE}`;
  const { spec, command, target, isPlan } = given;
  const rows = crews.store.read();
  const own = ownSessionId(deps.env);
  if (!own) return "crew direct: cannot identify the calling overseer";
  const run = crewOn(rows, crews, spec);
  if (run && run.state !== "finished") {
    // A spec with a crew of its own is that crew's.
    const theirs = spec === undefined ? crewOn(rows, crews, target) : undefined;
    const refused = strangerRefusal(run, own) ?? (theirs && theirs.state !== "finished" ? `${target} has a crew of its own` : undefined);
    return refused ? `crew direct: ${refused}` : execute(command);
  }
  if (!isPlan) return "crew direct: before the crew starts only plan show and plan revise run";
  const busy = onTheBoardsCrew(rows, { commonDir: crews.commonDir, spec: target });
  if (busy) return `crew direct: ${busy}`;
  if (readPlansAt(root, deps, deps.now()).joined(target)?.spec.specBranch) return `crew direct: ${target} was started already. Next: crew start --spec ${target}`;
  return execute(command);
}
