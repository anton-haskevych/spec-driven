import { recheckOffers } from "../../crew/slot-recheck";
import { targetKey } from "../../crew/reservations-document";
import { cancellation, reserveSelection, type Attempt } from "./launch-admission";
import { storedGrant } from "../../crew/run-authority";
import { betweenWrites } from "../../workspaces/admission";
import { EditInProgress } from "../../workspaces/edit-marker";
import { preparationScope } from "../../crew/pickup-scope";
import { legacyEffect } from "../../runtime/legacy-writer";
import type { PhaseEdges } from "../../core/phase-edges";
import { loadObservedBoardInputs } from "../../board/load";
import { replaceableRows } from "./replaceable-rows";
import { appendReceipt } from "../../crew/launch-receipt";
import { ownSessionId } from "../../sessions/own";
import { launchControl, serializeLaunch } from "./launch-control";
import { launchCheck } from "./targeted-launch";
import { phaseProgress } from "../../crew/worker-progress";
import { workerStart } from "../../crew/start-request";
import { launchRequest, type LaunchRequest } from "../../launch/request";
import type { StartIdentity } from "../../runtime/worker-host";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { prClaimId } from "../../claims/pr-claim";
import { gitAt, gitCommonDir } from "../../core/git";
import { normalizePhaseHint } from "../../context/request";
import { isoTimestamp } from "../../core/schedule";
import { recreatedNotice, unsavedNotice } from "../../crew/left-work";
import { unsavedEdits } from "../../trees/uncommitted";
import { renderBrief, type BriefRequest } from "../../crew/brief";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { MACHINE_WORKERS } from "../../crew/machine";
import { parseRunFile, type LaunchedEntry } from "../../crew/run-state";
import { launchedLine, launchTitle } from "../../launch/title";
import { freshTreeNotes, placeForLaunch, type PlaceFn } from "../../launch/place-for-launch";
import { readLocalPlans } from "../../plan/read-plans";
import { laneSpecBranch } from "../../pr/groups";
import { loadSpecLayout } from "../../pr/load-layout";
import { renderPlacement } from "../trees";
import { shipOf } from "./launch-ship-mode";
import { finalPrReview, unfinishedFinal } from "./unfinished-final";

export interface CrewLaunchRequest {
  subCommand: "execute" | "babysit";
  spec: string;
  target: string;
  hold: boolean;
  notes: readonly string[];
  // The changes request the PR's worker is started for, so it is not started for it twice.
  review?: number;
  picked?: { edges?: PhaseEdges; original?: string; handoff?: string; mergeBack?: true };
}

export interface CrewLaunchResult {
  text: string;
  launched?: LaunchedEntry;
  full?: true;
  uncertain?: true;
  edit?: EditInProgress;
}

function waiting(edit: EditInProgress): CrewLaunchResult {
  return { text: edit.reason + " · run crew tick to reassess", edit };
}

// Brief, placement, worker launch and the `## Launched` entry in one step, so the overseer never
// hand-writes a brief or edits run.md.
export async function launchCrewSession(request: CrewLaunchRequest, store: RunFileStore, deps: CrewDeps, place: PlaceFn,
  runText = request.picked?.original ?? store.read()): Promise<CrewLaunchResult> {
  if (runText === undefined) return { text: "crew launch: no run.md yet; run crew start first" };
  const root = store.projectDir ?? dirname(dirname(dirname(dirname(store.path))));
  const start = () => launchSelected(request, store, deps, place, runText, root);
  if (!deps.machine?.automatic || request.subCommand !== "execute") return start();
  const common = gitCommonDir(gitAt(root, deps.runner));
  if (!common.ok) return { text: common.reason };
  const target = { kind: request.subCommand, spec: request.spec, id: normalizePhaseHint(request.target) };
  const result = await betweenWrites(() => legacyEffect(root, deps.runner, start, {
    scope: () => preparationScope(common.value, target), operation: "prepare " + request.spec + " " + request.target,
  }));
  return result.ok ? result.value : { text: result.reason };
}

async function launchSelected(request: CrewLaunchRequest, store: RunFileStore, deps: CrewDeps, place: PlaceFn,
  runText: string, root: string): Promise<CrewLaunchResult> {
  const control = launchControl(store, deps, root, request.spec, runText);
  const run = parseRunFile(runText);
  if (run.state !== "running") return { text: "crew launch: resume the selected run first" };
  if (run.runner === undefined) return { text: "crew launch: can't tell who runs this crew; run crew start again" };
  const positionals = [request.subCommand, request.spec, request.target, ...(request.hold ? ["hold"] : [])];
  const valid = launchRequest(positionals);
  if (!valid.ok) return { text: `crew launch: ${valid.reason}` };
  const unfinished = unfinishedFinal(root, request, deps);
  if (unfinished) return { text: unfinished };
  const check = request.subCommand === "execute" && deps.machine?.automatic && !deps.machine.observe
    ? launchCheck(root, deps, request, deps.observeBoard ?? (() => loadObservedBoardInputs(root,
      { local: false, ownSessionId: ownSessionId(deps.env) }, deps, deps.now()))) : undefined;
  const common = check && gitCommonDir(gitAt(root, deps.runner));
  const repository = common && common.ok ? common.value : "";
  if (common && !common.ok) return { text: "crew launch: " + common.reason };
  let mergeBack = request.picked?.mergeBack;
  if (check && !request.picked) {
    const candidate = await check(runText, repository);
    if (typeof candidate === "string" || candidate instanceof EditInProgress) {
      const target = targetKey({ kind: "execute", spec: request.spec, id: normalizePhaseHint(request.target) });
      if (deps.machine) recheckOffers(deps.machine.directory(repository), { deps, withdraw: { store, text: runText, target } });
    }
    if (typeof candidate === "string") return { text: "crew launch: " + candidate };
    if (candidate instanceof EditInProgress) return waiting(candidate);
    mergeBack = candidate.mergeBack;
  }
  const reserved = await reserveSelection(request, store, deps, control);
  if (!reserved.ok) return { text: "crew launch: " + reserved.reason };
  const admission = reserved.value;
  if (!admission) return { text: "crew launch: the run's automatic start was already used or changed" };
  if (admission instanceof EditInProgress) return waiting(admission);
  if (!admission.ok) {
    if (admission.reason.startsWith("machine capacity reached")) {
      const full = `launch: ${MACHINE_WORKERS} of ${MACHINE_WORKERS} execution slots accounted for`;
      return { full: true, text: admission.reason.replace("machine capacity reached", full) };
    }
    return { text: "crew launch: " + admission.reason, ...(admission.reason === "crew capacity reached" && { full: true }) };
  }
  const attempt = admission.value;
  const cancel = cancellation(attempt, store, control);
  try {
    const prepared = await prepareLaunch({ request, store, deps, place, overseer: run.overseer ?? "unknown", runner: run.runner, words: valid.value, codex: attempt.runtime === "codex", mergeBack });
    if (!prepared.ok) return cancel(prepared.reason);
    const { tree, branch, checkout } = prepared;
    const selected = await check?.(store.read() ?? runText, repository, attempt.launchKey, tree);
    if (typeof selected === "string") return cancel("crew launch: " + selected);
    if (selected instanceof EditInProgress) return cancel(selected);
    if (selected && (selected.branch !== branch || (selected.tree && selected.tree !== tree)))
      return cancel("crew launch: expected " + selected.branch + (selected.tree ? " in " + selected.tree : "") + " but placed " + branch + " in " + tree);
    const replaces = await replaceableRows(store, deps, root, prepared.title);
    if (typeof replaces === "string") return cancel("crew launch: " + replaces);
    const review = selected?.review ?? finalPrReview(root, request, deps);
    const pin = review && checkout ? { ...checkout, review } : checkout;
    const held = await control(() => attempt.bind(tree, pin));
    if (!held.ok) return cancel("crew launch: not dispatched · " + held.reason);
    const bound = held.value;
    if (bound instanceof EditInProgress) return cancel(bound);
    if (!bound.ok) return cancel("crew launch: not dispatched · " + bound.reason);
    const blocker = async () => {
      if (!deps.pass) return;
      if (!check || !deps.pass.currentPackage()) return "the plugin package changed";
      const fresh = await check(store.read() ?? "", repository, attempt.launchKey, tree, true);
      if (typeof fresh === "string") return fresh;
      if (fresh instanceof EditInProgress) return fresh.reason;
      return fresh.branch === branch ? undefined : "its branch changed to " + fresh.branch;
    };
    return dispatchPrepared(prepared, attempt, store, deps, control, blocker, replaces, review);
  } catch (error) {
    return cancel("crew launch: preparation failed: " + String(error));
  }
}

interface Preparation {
  request: CrewLaunchRequest;
  store: RunFileStore;
  deps: CrewDeps;
  place: PlaceFn;
  overseer: string;
  runner: string;
  words: LaunchRequest;
  codex: boolean;
  mergeBack?: true;
}

async function prepareLaunch({ request, store, deps, place, overseer, runner, words, codex, mergeBack }: Preparation) {
  const failure = (reason: string) => ({ ok: false as const, reason });
  const placed = await placeForLaunch({ subCommand: request.subCommand, spec: request.spec, target: request.target, onlyFor: runner }, place);
  if (!placed.ok) return failure(`launch: ${placed.reason}`);
  const placement = renderPlacement(placed);
  const tree = placed.value.path;
  const edits = unsavedEdits(tree, deps.runner);
  if (!edits.ok) return failure("crew launch: " + edits.reason);
  const left = [recreatedNotice(placed.value), unsavedNotice(edits.value.paths)].filter(line => line !== undefined);
  const capture = codex || (request.subCommand === "execute" && existsSync(join(tree, ".git")));
  const head = capture ? gitAt(tree, deps.runner).out(["rev-parse", "HEAD"]) : undefined;
  if (head && !head.ok) return failure("crew launch: missing worker commit");
  const progress = capture && !(placed.value.kind === "added" && placed.value.offline) && request.subCommand === "execute" && existsSync(tree)
    ? phaseProgress(readLocalPlans(tree, deps, deps.now()), request.spec, request.target) : undefined;
  const checkout = head && { ...(progress && { progress }), head: head.value, branch: placed.value.branch, hold: request.hold };
  const target = request.subCommand === "babysit" ? { group: request.target } : { phase: normalizePhaseHint(request.target) };
  const ship: BriefRequest["ship"] = request.hold ? { mode: "hold-for-review", from: "spec" } : shipOf(tree, request.spec, deps);
  const specBranch = request.subCommand === "execute" ? laneOfLaunch(tree, request.spec, placed.value.branch, deps) : undefined;
  const brief = briefPath(store.path, request);
  mkdirSync(dirname(brief), { recursive: true });
  const message = renderBrief({ overseer, spec: request.spec, target, tree, ...(ship ? { ship } : {}), ...(specBranch ? { specBranch } : {}), ...(mergeBack && { mergeBack }),
    notes: [...request.notes, ...freshTreeNotes(placement), ...left] });
  writeFileSync(brief, message);
  return { ok: true as const, tree, branch: placed.value.branch, checkout, brief, message, placement, words, title: launchTitle(words.spec, words.subCommand, words.target) };
}

type Prepared = Extract<Awaited<ReturnType<typeof prepareLaunch>>, { ok: true }>;

async function dispatchPrepared(prepared: Prepared, attempt: Attempt, store: RunFileStore, deps: CrewDeps,
  control: ReturnType<typeof launchControl>, blocker: () => Promise<string | undefined>, replaces: readonly LaunchedEntry[], review?: string): Promise<CrewLaunchResult> {
  const { title, tree, words, brief, message, placement } = prepared;
  const changed = "its assignment changed";
  // Everything that can still stop the launch is checked, and who the worker is gets saved, before the send goes out.
  const gate = async ({ thread }: StartIdentity, issue: () => void) => {
    const blocked = await blocker();
    if (blocked) return blocked;
    const held = await control(async current => {
      if (deps.pass?.grant.version === 1 && storedGrant(current)?.attempt !== attempt.launchKey) return changed;
      if (!attempt.current()) return changed;
      if (thread && !await attempt.saveRoot(thread.id, thread.digest)) return "its new session could not be saved";
      if (attempt.current()) return void issue();
      attempt.unsent();
      return changed;
    });
    return held.ok ? held.value : held.reason;
  };
  const outcome = await deps.hosts[attempt.runtime].start(workerStart({ runtime: attempt.runtime, cwd: tree, title, request: words, brief: { text: message, file: brief }, revision: attempt.revision }), gate);
  if (outcome.kind === "not-started") return cancellation(attempt, store, control)("crew launch: " + outcome.reason, true);
  if (outcome.kind === "uncertain") return { uncertain: true, text: "Dispatch unconfirmed. Keep the reservation and reconcile before retrying.\n" + placement + "\nlaunch: " + outcome.reason };
  const { id, sessionId, firstTurn } = outcome.worker;
  const launched = { id, title, at: isoTimestamp(deps.now()) };
  try {
    if (!await serializeLaunch(store, () => attempt.receipt(id, sessionId && firstTurn ? { thread: sessionId, turn: firstTurn } : undefined))) return uncertain;
    const receipt = await control(async current => attempt.recorded(id) && appendReceipt(store, current, launched, review, replaces));
    if (!receipt.ok) return { uncertain: true, text: "crew launch: started " + id + " but its receipt is not saved · " + receipt.reason + ". Preserve the slot and reconcile before retrying." };
    return receipt.value ? { text: placement + "\n" + launchedLine(id, title), launched } : uncertain;
  } catch (error) {
    return { uncertain: true, text: "Dispatch unconfirmed. Keep the reservation and reconcile before retrying. " + String(error) };
  }
}

const uncertain = { uncertain: true as const, text: "crew launch: run or receipt changed. Preserve the slot and reconcile before retrying." };

// The record as the overseer's tick last fetched it: a lane worker's brief names its spec branch.
function laneOfLaunch(tree: string, spec: string, branch: string, deps: CrewDeps): string | undefined {
  const layout = existsSync(tree) ? loadSpecLayout(tree, deps.runner, spec, { fetch: false, now: deps.now() }) : undefined;
  return layout && laneSpecBranch(layout, branch);
}

function briefPath(runPath: string, request: CrewLaunchRequest): string {
  const target = request.subCommand === "babysit" ? prClaimId(request.target) : normalizePhaseHint(request.target);
  return join(dirname(runPath), "briefs", `${request.spec}#${target}.md`);
}
