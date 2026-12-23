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
import { crewRuntime } from "./runtime";
import { crewHost } from "../../runtime/crew-host";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { prClaimId } from "../../claims/pr-claim";
import { gitAt, gitCommonDir } from "../../core/git";
import { normalizePhaseHint } from "../../context/request";
import { isoTimestamp } from "../../core/schedule";
import { findSpecs } from "../../core/spec-folders";
import { recreatedNotice, unsavedNotice } from "../../crew/left-work";
import { unsavedEdits } from "../../trees/uncommitted";
import { renderBrief, type BriefRequest } from "../../crew/brief";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { MACHINE_WORKERS } from "../../crew/machine";
import { parseRunFile, type LaunchedEntry } from "../../crew/run-state";
import { readSpecFields } from "../../graph/spec-fields";
import { launchedLine } from "../../launch/background";
import { freshTreeNotes, placeForLaunch, type PlaceFn } from "../../launch/place-for-launch";
import { readLocalPlans } from "../../plan/read-plans";
import { loadSettings } from "../../playbook/settings";
import { laneSpecBranch } from "../../pr/groups";
import { loadSpecLayout } from "../../pr/load-layout";
import { renderPlacement } from "../trees";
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
  const valid = crewRuntime(deps).prepare(".", positionals);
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
  const admission = await reserveSelection(request, store, deps, control);
  if (!admission) return { text: "crew launch: selected run changed or named setup in progress" };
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
    const prepared = await prepareLaunch({ request, store, deps, place, overseer: run.overseer ?? "unknown", runner: run.runner, positionals, mergeBack });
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
    const bound = await control(() => attempt.bind(tree, pin));
    if (!bound) return cancel("crew launch: the run or its controller changed before dispatch");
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
  positionals: string[];
  mergeBack?: true;
}

async function prepareLaunch({ request, store, deps, place, overseer, runner, positionals, mergeBack }: Preparation) {
  const runtime = crewRuntime(deps);
  const failure = (reason: string) => ({ ok: false as const, reason });
  const placed = await placeForLaunch({ subCommand: request.subCommand, spec: request.spec, target: request.target, onlyFor: runner }, place);
  if (!placed.ok) return failure(`launch: ${placed.reason}`);
  const placement = renderPlacement(placed);
  const tree = placed.value.path;
  const edits = unsavedEdits(tree, deps.runner);
  if (!edits.ok) return failure("crew launch: " + edits.reason);
  const left = [recreatedNotice(placed.value), unsavedNotice(edits.value.paths)].filter(line => line !== undefined);
  const inTree = runtime.prepare(tree, positionals);
  if (!inTree.ok) return failure(`crew launch: ${inTree.reason}`);
  const capture = crewHost() || (request.subCommand === "execute" && existsSync(join(tree, ".git")));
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
  return { ok: true as const, tree, branch: placed.value.branch, checkout, brief, message, placement, ...inTree.value };
}

type Prepared = Extract<Awaited<ReturnType<typeof prepareLaunch>>, { ok: true }>;

async function dispatchPrepared(prepared: Prepared, attempt: Attempt, store: RunFileStore, deps: CrewDeps,
  control: ReturnType<typeof launchControl>, blocker: () => Promise<string | undefined>, replaces: readonly LaunchedEntry[], review?: string): Promise<CrewLaunchResult> {
  const { title, start, brief, message, placement } = prepared;
  let sent = false;
  try {
    const send = async <T>(issue: () => Promise<T>, boundary?: "thread/name/set" | "turn/start") => {
      const blocked = await blocker();
      const pending = !blocked && await control(async current => {
        if (deps.pass?.grant.version === 1 && storedGrant(current)?.attempt !== attempt.launchKey) return;
        if (!attempt.current()) return;
        sent = true;
        return { reply: issue() };
      });
      if (!pending) {
        if (boundary) attempt.unsent();
        throw Error("crew launch: " + (blocked ?? "controller or assignment changed"));
      }
      return pending.reply;
    };
    const save: typeof attempt.saveRoot = (...args) => serializeLaunch(store, () => attempt.saveRoot(...args));
    const session = await send(() => start(brief, message, save, send));
    const text = [placement, launchedLine(session, title)].join("\n");
    if (!session.ok) return { uncertain: true, text: "Dispatch unconfirmed. Keep the reservation and reconcile before retrying.\n" + text };
    const at = isoTimestamp(deps.now());
    const launched = { id: session.value.id, title, at };
    const { thread, turn } = session.value;
    if (!await serializeLaunch(store, () => attempt.receipt(launched.id, thread && turn ? { thread, turn } : undefined))) return uncertain;
    if (!await control(async current => attempt.recorded(launched.id) && appendReceipt(store, current, launched, review, replaces))) return uncertain;
    return { text, launched };
  } catch (error) {
    if (!sent) return cancellation(attempt, store, control)(error instanceof Error ? error.message : String(error), true);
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
