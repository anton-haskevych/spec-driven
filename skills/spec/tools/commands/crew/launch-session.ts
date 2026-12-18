import type { PhaseEdges } from "../../core/phase-edges";
import { loadObservedBoardInputs } from "../../board/load";
import { withSection, sectionLines } from "../../core/markdown-sections";
import { ownSessionId } from "../../sessions/own";
import { launchCheck } from "./targeted-launch";
import { consumeContinuation } from "../../crew/retirement";
import { phaseProgress } from "../../crew/worker-progress";
import { crewRuntime } from "./runtime";
import { crewHost } from "../../runtime/crew-host";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { prClaimId } from "../../claims/pr-claim";
import { gitAt, gitCommonDir } from "../../core/git";
import { normalizePhaseHint } from "../../context/request";
import { isoTimestamp } from "../../core/schedule";
import { findSpecs } from "../../core/spec-folders";
import { admitBackground } from "../../crew/background-admission";
import { renderBrief, type BriefRequest } from "../../crew/brief";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { MACHINE_WORKERS } from "../../crew/machine";
import { parseRunFile, withLaunched, withLog, type LaunchedEntry } from "../../crew/run-state";
import { readSpecFields } from "../../graph/spec-fields";
import { launchedLine } from "../../launch/background";
import { freshTreeNotes, placeForLaunch, type PlaceFn } from "../../launch/place-for-launch";
import { readLocalPlans } from "../../plan/read-plans";
import { loadSettings } from "../../playbook/settings";
import { laneSpecBranch } from "../../pr/groups";
import { loadSpecLayout } from "../../pr/load-layout";
import { renderPlacement } from "../trees";

export interface CrewLaunchRequest {
  subCommand: "execute" | "babysit";
  spec: string;
  target: string;
  hold: boolean;
  notes: readonly string[];
  picked?: { edges?: PhaseEdges };
}

export interface CrewLaunchResult {
  text: string;
  launched?: LaunchedEntry;
  full?: true;
}

// Brief, placement, worker launch and the `## Launched` entry in one step, so the overseer never
// hand-writes a brief or edits run.md.
export async function launchCrewSession(request: CrewLaunchRequest, store: RunFileStore, deps: CrewDeps, place: PlaceFn): Promise<CrewLaunchResult> {
  const runText = store.read();
  if (runText === undefined) return { text: "crew launch: no run.md yet; run crew start first" };
  const run = parseRunFile(runText);
  if (run.runner === undefined) return { text: "crew launch: can't tell who runs this crew; run crew start again" };
  const overseer = run.overseer ?? "unknown";
  const positionals = [request.subCommand, request.spec, request.target, ...(request.hold ? ["hold"] : [])];
  const host = crewHost();
  const runtime = crewRuntime(deps);
  const valid = runtime.prepare(".", positionals);
  if (!valid.ok) return { text: `crew launch: ${valid.reason}` };
  const root = store.projectDir ?? dirname(dirname(dirname(dirname(store.path))));
  const check = request.subCommand === "execute" && deps.machine?.automatic && !deps.machine.observe
    ? launchCheck(root, deps, request, deps.observeBoard ?? (() => loadObservedBoardInputs(root,
      { local: false, ownSessionId: ownSessionId(deps.env) }, deps, deps.now()))) : undefined;
  const common = check && gitCommonDir(gitAt(root, deps.runner));
  const repository = common && common.ok ? common.value : "";
  if (check && (!repository || (!request.picked && !await check(runText, repository)))) return { text: "crew launch: target not eligible" };
  const admission = await admitBackground(store, deps, runText, {
    kind: request.subCommand, spec: request.spec,
    id: request.subCommand === "execute" ? normalizePhaseHint(request.target) : request.target,
  });
  if (!admission.ok) {
    if (admission.reason.startsWith("machine capacity reached")) {
      const full = `launch: ${MACHINE_WORKERS} of ${MACHINE_WORKERS} execution slots accounted for`;
      return { full: true, text: admission.reason.replace("machine capacity reached", full) };
    }
    return { text: "crew launch: " + admission.reason, ...(admission.reason === "crew capacity reached" && { full: true }) };
  }
  const attempt = admission.value;
  const cancel = async (text: string) => !await attempt.cancel() ? uncertain : { text };
  const placed = await placeForLaunch({ subCommand: request.subCommand, spec: request.spec, target: request.target, onlyFor: run.runner }, place);
  if (!placed.ok) return cancel(`launch: ${placed.reason}`);
  const placement = renderPlacement(placed);
  const tree = placed.value.path;
  const inTree = runtime.prepare(tree, positionals);
  if (!inTree.ok) return cancel(`crew launch: ${inTree.reason}`);
  const capture = host || (request.subCommand === "execute" && existsSync(join(tree, ".git")));
  const head = capture ? gitAt(tree, deps.runner).out(["rev-parse", "HEAD"]) : undefined;
  if (head && !head.ok) return cancel("crew launch: missing worker commit");
  const progress = capture && !(placed.value.kind === "added" && placed.value.offline) && request.subCommand === "execute" && existsSync(tree)
    ? phaseProgress(readLocalPlans(tree, deps, deps.now()), request.spec, request.target) : undefined;
  const checkout = head && { ...(progress && { progress }), head: head.value, branch: placed.value.branch, hold: request.hold };
  const selected = await check?.(runText, repository, attempt.launchKey);
  if (check && (!selected || selected.branch !== placed.value.branch || (selected.tree && selected.tree !== tree)))
    return cancel("crew launch: target or checkout changed before dispatch");
  if (!await attempt.bind(tree, checkout)) return cancel("crew launch: checkout or assignment changed before dispatch");

  const target = request.subCommand === "babysit" ? { group: request.target } : { phase: normalizePhaseHint(request.target) };
  const ship: BriefRequest["ship"] = request.hold ? { mode: "hold-for-review", from: "spec" } : shipOf(tree, request.spec, deps);
  const specBranch = request.subCommand === "execute" ? laneOfLaunch(tree, request.spec, placed.value.branch, deps) : undefined;
  const brief = briefPath(store.path, request);
  mkdirSync(dirname(brief), { recursive: true });
  const message = renderBrief({ overseer, spec: request.spec, target, tree, ...(ship ? { ship } : {}), ...(specBranch ? { specBranch } : {}), notes: [...request.notes, ...freshTreeNotes(placement)] });
  writeFileSync(brief, message);

  if (store.read() !== runText) return cancel("crew launch: run changed before dispatch");
  if (!attempt.current()) return cancel("crew launch: claim changed before dispatch");
  const { title, start } = inTree.value;
  const session = await start(brief, message);
  const text = [placement, launchedLine(session, title)].join("\n");
  if (!session.ok) return { text: "Dispatch unconfirmed. Keep the reservation and reconcile before retrying.\n" + text };
  const at = isoTimestamp(deps.now());
  const launched = { id: session.value.id, title, at };
  const { thread, turn } = session.value;
  if (!await attempt.receipt(launched.id, thread && turn ? { thread, turn } : undefined)) return uncertain;
  const recorded = selected?.review ? withSection(runText, "Review launches",
    [...sectionLines(runText, "Review launches"), "- " + selected.review]) : runText;
  const current = consumeContinuation(recorded, [launched]);
  const next = withLog(withLaunched(current, [...parseRunFile(current).launched, launched]), [`${at} launched ${launched.id} · ${launched.title}`]);
  if (!changeIfUnchanged(store.path, runText, next)) return uncertain;
  return { text, launched };
}

const uncertain = { text: "crew launch: run or receipt changed. Preserve the slot and reconcile before retrying." };

// The record as the overseer's tick last fetched it: a lane worker's brief names its spec branch.
function laneOfLaunch(tree: string, spec: string, branch: string, deps: CrewDeps): string | undefined {
  const layout = existsSync(tree) ? loadSpecLayout(tree, deps.runner, spec, { fetch: false, now: deps.now() }) : undefined;
  return layout && laneSpecBranch(layout, branch);
}

function briefPath(runPath: string, request: CrewLaunchRequest): string {
  const target = request.subCommand === "babysit" ? prClaimId(request.target) : normalizePhaseHint(request.target);
  return join(dirname(runPath), "briefs", `${request.spec}#${target}.md`);
}

// The placed tree's copy: a fresh tree is cut from origin's default branch, where `spec.ts ship` lands.
// The spec's ship: wins; settings pr.ship is the project's default.
// An upgraded spec's ship mode is on the record, as last fetched: the overseer's tick fetched it.
function shipOf(tree: string, spec: string, deps: CrewDeps): BriefRequest["ship"] {
  if (!existsSync(tree)) return undefined;
  const [folder] = findSpecs(tree, spec);
  const own = folder ? readSpecFields(folder.dir, readLocalPlans(tree, deps, deps.now()).fields(spec)).meta.ship : undefined;
  if (own) return { mode: own, from: "spec" };
  const fallback = loadSettings(tree).pr.ship;
  return fallback ? { mode: fallback, from: "settings" } : undefined;
}
