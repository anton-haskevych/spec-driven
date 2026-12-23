import { gitAt, gitCommonDir } from "../../core/git";
import { listOutbox, outboxDir } from "../../record/outbox";
import type { BoardInputs } from "../../board/inputs";
import { loadObservedBoardInputs } from "../../board/load";
import type { CrewDeps } from "../../crew/deps";
import { parseRunFile } from "../../crew/run-state";
import { parseLaunchTitle } from "../../launch/title";
import { callerContext } from "../../runtime/caller-context";
import { claudeHistory } from "../../runtime/claude/controller-history";
import { ownSessionId } from "../../sessions/own";

function savedWork(board: BoardInputs, text: string) {
  const run = parseRunFile(text);
  const names = run.spec ? [run.spec] : new Set([
    ...run.launched.map(job => parseLaunchTitle(job.title)?.spec),
    ...run.unanswered.map(q => q.spec),
    ...board.claims.map(row => row.claim.spec),
    ...Array.from(board.states, ([name, state]) => state.inFlight?.length || board.plans.joined(name)?.questions?.length ? name : undefined),
  ]);
  const lines = ["Board " + board.base.branch + " " + board.base.sha];
  if (board.base.fetch === "local" || !board.base.fetch.ok || board.plans.pending ||
    (board.plans.record.kind === "read" && !board.plans.record.live)) lines.push("Check freshness and pending writes before acting.");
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

export async function transferContext(root: string, deps: CrewDeps, text: string, owner: string) {
  const lines = ["Saved work and history are context only. No new permissions.", text.trimEnd()];
  try {
    const common = gitCommonDir(gitAt(root, deps.runner));
    const spec = parseRunFile(text).spec;
    if (common.ok) for (const entry of listOutbox(outboxDir(common.value))) {
      if (!entry.refused?.startsWith("Unconfirmed crew decision")) continue;
      if (spec && (!entry.args || typeof entry.args !== "object" || !("spec" in entry.args) || entry.args.spec !== spec)) continue;
      lines.push("Reconcile unsent #" + entry.n + " " + entry.command + " " + JSON.stringify(entry.args));
    }
    const observed = await (deps.observeBoard?.() ?? loadObservedBoardInputs(root,
      { local: false, ownSessionId: ownSessionId(deps.env) }, deps, deps.now()));
    lines.push(...(observed.ok ? savedWork(observed.value, text) : ["Board unavailable · " + observed.reason]));
  } catch (error) { lines.push("Board unavailable · " + String(error)); }
  const caller = callerContext();
  try {
    const messages = await caller?.history?.(owner, root) ?? claudeHistory(deps.claudeHome, owner, root);
    if (messages?.length) return [...lines, "Conversation excerpts for " + owner + " (may be incomplete)",
      ...messages.slice(-30).map(line => JSON.stringify(line.slice(0, 2000)))].join("\n");
  } catch (error) { lines.push("History unavailable · " + String(error)); }
  return [...lines, "History unavailable for " + owner + ". Preserve unresolved decisions and holds."].join("\n");
}
