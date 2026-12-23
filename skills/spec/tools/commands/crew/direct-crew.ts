import type { CrewDeps } from "../../crew/deps";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { onTheBoardsCrew } from "../../crew/rules/starting";
import { strangerRefusal } from "../../crew/rules/takeover";
import { SPEC_NAME } from "../../launch/title";
import { readPlansAt } from "../../plan/read-plans";
import { revisionScope } from "../../plan/revision/scope";
import { withControllerWrite } from "../../record/controller-write";
import { ownSessionId } from "../../sessions/own";

// `crew direct`: what an overseer may change about a phase that is not its own. Before a crew starts it may correct the
// plan the same way.

export const DIRECT_USAGE = "crew direct [--spec <spec>] <plan | ship | spec-status | question answer | phase …>";

type Execute = (command: string[]) => Promise<string>;

export async function directWork(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, execute: Execute): Promise<string> {
  const given = parse(args);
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
    return refused ? `crew direct: ${refused}` : withControllerWrite(own, () => execute(command));
  }
  if (!isPlan) return "crew direct: before the crew starts only plan show and plan revise run";
  const busy = onTheBoardsCrew(rows, { commonDir: crews.commonDir, spec: target });
  if (busy) return `crew direct: ${busy}`;
  if (readPlansAt(root, deps, deps.now()).joined(target)?.spec.specBranch) return `crew direct: ${target} was started already. Next: crew start --spec ${target}`;
  return withControllerWrite("setup by " + own, () => execute(command));
}

const VERBS = ["plan", "ship", "spec-status", "question", "phase"];
const PHASE_CHANGES = ["set", "add", "split", "move", "task", "park", "unpark", "note"];

interface Direction { spec?: string; command: string[]; target: string; isPlan: boolean }

function parse(args: readonly string[]): Direction | undefined {
  const spec = args[0] === "--spec" ? args[1] : undefined;
  const words = args.slice(spec === undefined ? 0 : 2);
  // An overseer from before the hub names itself first, or says --before-start.
  const command = VERBS.includes(words[0] ?? "") ? words : words.slice(1);
  const [verb = "", action = "", name] = command;
  const target = verb === "ship" || verb === "spec-status" ? action : name;
  const isPlan = spec !== undefined && revisionScope("update", [spec], command);
  const isAllowed = isPlan || verb === "ship" || verb === "spec-status" || (verb === "question" && action === "answer") || (verb === "phase" && PHASE_CHANGES.includes(action));
  if (!isAllowed || !target || !SPEC_NAME.test(target) || (spec !== undefined && spec !== target)) return undefined;
  return { ...(spec !== undefined && { spec }), command, target, isPlan };
}
