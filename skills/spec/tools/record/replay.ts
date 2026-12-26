import { phaseCommandName } from "./change-words";
import type { ChangePlanners } from "./next-group";
import { readAuthor } from "./saved-author";
import type { SavedChange } from "./unsent";
import type { RecordPlan } from "./write";

type Replay = { kind: "ready"; plan: RecordPlan } | { kind: "unknown" } | { kind: "recover"; reason: string };

export function replay(change: SavedChange, planners: ChangePlanners): Replay {
  const { command, args, actor, facts } = change;
  const problem = change.authorProblem ?? readAuthor({ ...(actor !== undefined && { actor }), ...(facts !== undefined && { facts }) }).authorProblem;
  if (problem) return { kind: "recover", reason: problem };
  const planner = Object.hasOwn(planners, command) && planners[command];
  if (!planner) return { kind: "unknown" };
  const plan = planner(args, actor);
  if (plan) return { kind: "ready", plan };
  const reason = phaseCommandName(command) === "tick" || command === "note" ? `the ${command} has conflicting or unreadable writer details or evidence` : "it can't be read";
  return { kind: "recover", reason };
}
