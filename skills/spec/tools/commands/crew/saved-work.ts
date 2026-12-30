import { isBaseGoodToShow, type BoardInputs } from "../../board/inputs";
import { isGoodToShow } from "../../record/read";
import { loadBoardInputs } from "../../board/load";
import type { CrewDeps } from "../../crew/deps";
import { ownSessionId } from "../../sessions/own";

// What a crew works on, as the board has it, for whoever may take it over.

interface CrewWork {
  spec?: string;
  specs: readonly string[];
}

export async function savedWork(root: string, deps: Pick<CrewDeps, "observeBoard" | "runner" | "asyncRunner" | "claudeHome" | "env" | "now">, work: CrewWork): Promise<string[]> {
  try {
    const observed = await (deps.observeBoard?.() ?? loadBoardInputs(root,
      { local: false, readNow: "nothing", onlyShows: true, turnsLater: true, ownSessionId: ownSessionId(deps.env), names: work.spec ? [work.spec] : undefined }, deps, deps.now()));
    return observed.ok ? workLines(observed.value, work) : ["Board unavailable · " + observed.reason];
  } catch (error) { return ["Board unavailable · " + String(error)]; }
}

function workLines(board: BoardInputs, { spec, specs }: CrewWork) {
  const names = spec ? [spec] : new Set([
    ...specs,
    ...board.claims.map(row => row.claim.spec),
    ...Array.from(board.states, ([name, state]) => state.inFlight?.length || board.plans.joined(name)?.questions?.length ? name : undefined),
  ]);
  const lines = ["Board " + board.base.branch + " " + board.base.sha];
  if (!isBaseGoodToShow(board.base) || board.plans.pending ||
    (board.plans.record.kind === "read" && !isGoodToShow(board.plans.record))) lines.push("Check freshness and pending writes before acting.");
  for (const name of names) {
    if (!name) continue;
    const state = board.states.get(name);
    const node = board.nodes.get(name);
    if (!state) lines.push("Missing plan for " + name);
    lines.push(JSON.stringify({ name, ship: node?.meta.ship, branch: node?.specBranch && { ...node.specBranch, pushes: undefined }, prs: board.prDocs.get(name),
      phases: state?.phases.map(p => [p.id, p.name, p.done ? "done" : "open"]),
      claims: board.claims.filter(row => row.claim.spec === name),
      questions: board.plans.joined(name)?.questions, handoffs: state?.inFlight }));
  }
  return lines;
}
