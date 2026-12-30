import type { BoardInputs } from "../../board/inputs";
import { loadBoardInputs } from "../../board/load";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import type { CrewDeps } from "../../crew/deps";
import { keepingStates, readPlansAt, type PlanSource } from "../../plan/read-plans";
import { ownSessionId } from "../../sessions/own";
import type { JoinDeps } from "../join";
import { executionDeps } from "./runtime";

export interface ObservedPlans {
  runner: Runner;
  plans: PlanSource;
  board: Result<{ inputs: BoardInputs; crew: CrewDeps }>;
}

export async function observePlans(root: string, deps: JoinDeps | CrewDeps, names: readonly string[]): Promise<ObservedPlans> {
  const now = deps.now();
  const own = ownSessionId(deps.env ?? {});
  const local = (reason: string): ObservedPlans => ({
    runner: deps.runner, plans: keepingStates(readPlansAt(root, deps, now)), board: { ok: false, reason },
  });
  if (!own) return local("session unavailable");
  const crew = "hosts" in deps ? deps : { ...executionDeps(), runner: deps.runner, asyncRunner: deps.asyncRunner, now: deps.now, env: deps.env ?? {} };
  try {
    const board = await (crew.observeBoard?.() ?? loadBoardInputs(root, { local: false, ownSessionId: own, names, readNow: "nothing", onlyShows: true, turnsLater: true }, crew, now));
    if (!board.ok) return local(board.reason);
    const plans = keepingStates(board.value.plans, board.value.states.values());
    return { runner: deps.runner, plans, board: { ok: true, value: { inputs: board.value, crew } } };
  } catch (error) { return local(String(error)); }
}
