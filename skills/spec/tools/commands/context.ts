import { isoDay } from "../core/schedule";
import { observedReleases, statusEvidence } from "../context/release-lines";
import { displacedLines } from "../plan/displaced-changes";
import { planProblem } from "../plan/progress";
import type { Assignment } from "../crew/assignment";
import { workerStartup } from "../context/worker-startup";
import { savePack, wholeAnswer } from "../context/worker-result";
import { workerNotes, wholeNotes } from "../context/in-flight";
import { hostname } from "node:os";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findSpecs } from "../core/spec-folders";
import { diskReader, docsOf, type AnySpec } from "../core/spec-docs";
import type { PhaseState } from "../core/spec-state";
import { readPlansAt, type PlanReadDeps, type PlanSource } from "../plan/read-plans";
import { boardLine, treeAheadLine } from "../context/board-lines";
import { planAuthorLine } from "../context/plan-author";
import { babysitPack } from "../context/babysit-pack";
import { specLayout } from "../pr/groups";
import { executePack, resumePack, unpickedPack, type PackInput } from "../context/packs";
import { systemOriginReads, type ReadOrigin } from "../context/on-origin";
import { pickUp, savedWork, type PickedUp } from "../context/pick-up";
import { neighborhoodReport } from "./graph";
import { standingShip } from "../graph/spec-fields";
import type { SpecMeta } from "../core/spec-meta";
import { hasFinishedStatus } from "../graph/nodes";
import { loadSpecsAround } from "../mainline/load-specs";
import { readySet } from "../ready/ready-set";
import { loadProjectLessons } from "../lessons/project-ledger";
import { doctorReport } from "./doctor";
import { playbooksForGuide, playbooksForSpec } from "../playbook/playbooks";
import { describeSettings, loadSettings } from "../playbook/settings";
import type { ContextRequest } from "../context/request";
import { existingPlanRefusal } from "../context/existing-plan";
import { withoutContext } from "../context/without-context";
import type { PhaseWorkflow, WorkflowEntry } from "../context/overview";
import { specsInPlay } from "../context/infer-spec";
import { systemRunner, type Runner } from "../core/run";
import { heldByOthers, type HeldRead } from "../claims/live";
import { claimEvidence } from "../crew/claim-evidence";
import { systemCrewDeps } from "../crew/deps";
import { overseerChat, workerHosts } from "./crew/worker-hosts";
import { specsInFlight } from "../context/held-phases";
import { defaultClaudeHome } from "../sessions/live";
import { systemClaimsHere, type ClaimsHereReader } from "../context/claims-here";
import { loadPackReferences } from "../context/references";
import { namedFollowUp, phaseInView, selectExecutePhase } from "../context/select-phase";
import { coverLines, coveringCards } from "../cards/cover";
import type { Env } from "../core/env";
import { sessionLine, sessionsOnSpec } from "../sessions/list";
import { listenHere } from "../sessions/listen";
import type { Listener } from "../sessions/news-rules";
import { openSessions } from "../sessions/open-sessions";
import { ownSession, ownSessionId } from "../sessions/own";
import { boardWriter } from "../sessions/facts";
import { crewId } from "../runtime/identity";
import { gitAt } from "../core/git";
import { recordPortsOf } from "../sync/write-ports";
import type { SessionActor } from "../sessions/session-doc";
import { recordViewOf } from "../record/read";

const DOCTOR_LINES = 6;
const PACK_MODES = new Set(["resume", "status", "execute", "route", "babysit"]);
// The modes that lead into work somebody may have started.
export const CONTINUING_MODES = new Set(["resume", "execute", "route"]);
// Whoever only asks for the status goes on with what it was doing.
const LISTENING_MODES = new Set(["resume", "execute", "route", "babysit"]);
const INFERRING_MODES = new Set(["resume", "status", "execute"]);
const CONVERSATION_FIRST = "If this conversation already resumed or executed another spec, use that one instead (re-run `spec.ts context <mode> <that spec>`).";
const NOTHING_HERE = "No spec named, and nothing in this tree points at one (no claim here, no changed spec files).";
const APPLY_TOP_READY =
  "If this conversation already resumed or executed a spec, use that one. Otherwise run `spec.ts board ready --for me --json --local` (your work and unowned work), take its top row (focus specs rank first) and run its `next` sub-command for that spec (for execute, let its pack choose without a phase hint and skip specs with no available design or code) in this session. Say so in one line, `<next> <spec> [<phase>] — <title>`, under `Say if wrong:`.";

export type HeldReader = (projectDir: string) => HeldRead | Promise<HeldRead>;

export interface ContextDeps extends PlanReadDeps, WorkflowEntry {
  readHeld: HeldReader;
  readClaimsHere: ClaimsHereReader;
  // Absent for a route that says nothing about other computers.
  origin?: ReadOrigin;
  env?: Env;
  now?: () => Date;
  worker?: Assignment;
  // Of a PR's babysitter that a crew sent.
  sentWithHold?: boolean;
}

export function systemContextDeps(runner: Runner = systemRunner): ContextDeps {
  return {
    runner,
    readHeld: (projectDir) => heldByOthers(projectDir, { runner, claudeHome: defaultClaudeHome(), env: process.env,
      evidence: (commonDir, claims) => claimEvidence(systemCrewDeps(workerHosts, overseerChat), commonDir, claims) }),
    readClaimsHere: systemClaimsHere,
    origin: systemOriginReads(runner),
    env: process.env,
  };
}

export async function contextPack(projectDir: string, request: ContextRequest & { inferredFrom?: string },
  deps: ContextDeps = systemContextDeps()): Promise<string> {
  const refusal = deps.onWorkflow && existingPlanRefusal(projectDir, request, deps, deps.now?.() ?? new Date());
  if (refusal) return refusal;
  if (!PACK_MODES.has(request.mode) || request.mode === "route") deps.onWorkflow?.(request.mode);
  if (!PACK_MODES.has(request.mode)) return "";
  const target = request.name ? { name: request.name, hint: request.hint, inferredFrom: request.inferredFrom } : inferContextTarget(projectDir, request, deps);
  const pack = typeof target === "string" ? target : await specPack(projectDir, { ...request, hint: target.hint }, target, deps);
  if (pack || !deps.onWorkflow || request.mode === "route") return pack;
  if (request.mode !== "status" || !request.name) return withoutContext(request, deps.worker !== undefined);
  // An old layout has a status too, and only the guide knows how to read it.
  deps.onWorkflow("status");
  return "";
}

export function inferContextTarget(projectDir: string, request: ContextRequest, deps: Pick<ContextDeps, "runner" | "readClaimsHere">) {
  if (!INFERRING_MODES.has(request.mode)) return "";

  const [claim, ...otherClaims] = deps.readClaimsHere(projectDir);
  if (claim && otherClaims.every(({ spec }) => spec === claim.spec)) {
    return { name: claim.spec, hint: request.hint ?? claim.phase, inferredFrom: `this tree's claim on phase ${claim.phase}` };
  }

  const candidates = specsInPlay(projectDir, deps.runner);
  if (candidates === undefined) return "";
  const [only] = candidates;
  if (only !== undefined && candidates.length === 1) return { name: only, hint: request.hint, inferredFrom: "changed files" };
  if (candidates.length === 0) return request.mode === "execute" ? `${NOTHING_HERE} ${APPLY_TOP_READY}` : `${NOTHING_HERE} Infer it from the conversation.`;
  return `No spec named; the changed files belong to ${candidates.join(", ")}. Ask which one.`;
}

function loadTarget(projectDir: string, name: string, mode: string, deps: ContextDeps) {
  const specs = findSpecs(projectDir, name);
  if (specs.length !== 1 || !specs[0]) return "";

  const listen = (listener: Listener) => deps.env && LISTENING_MODES.has(mode) && listenHere(gitAt(projectDir, deps.runner), ownSessionId(deps.env), listener);
  // Before the plan is read, so a change in between is told.
  listen({ spec: specs[0].name });
  const plans = readPlansAt(projectDir, deps, deps.now?.() ?? new Date());
  if (mode === "status" || mode === "babysit") {
    const problem = planProblem(plans, specs);
    if (problem) return (mode === "status" ? "Status unavailable: " : "Stop: ") + problem;
  }
  const found = plans.state(specs[0]);
  const hasLedger = existsSync(join(found.spec.dir, "ledger", "INDEX.md"));
  if (deps.worker && !hasLedger) return "Stop: missing ledger/INDEX.md. Check the spec layout before proceeding.";
  if (!found.hasProgress || !hasLedger) return "";
  return { plans, found, listen };
}

async function specPack(projectDir: string, request: ContextRequest, { name, inferredFrom }: { name: string; inferredFrom?: string }, deps: ContextDeps): Promise<string> {
  const loaded = loadTarget(projectDir, name, request.mode, deps);
  if (typeof loaded === "string") return loaded;
  const { plans, found, listen } = loaded;
  const { nodes } = loadSpecsAround(projectDir, [name], plans, deps.runner);
  const doctor = doctorReport(projectDir, name, deps.runner, { nodes, plans }).split("\n").slice(0, DOCTOR_LINES).join("\n");
  const mode = request.mode === "route" ? "resume" : request.mode;
  const history = request.name ? { dir: projectDir, runner: deps.runner } : undefined;
  const table = mode !== "execute" && mode !== "babysit";
  const block = (body: string) => packBlock(found.spec.name, mode, inferredFrom, withBoardLines(plans, found.spec, body, { ...deps, table }, history));
  const node = nodes.get(found.spec.name);
  const settings = settingsLine(projectDir, deps.runner, mode === "status" || mode === "babysit" ? node?.meta : undefined);
  if (mode === "babysit") {
    const plan = plans.joined(found.spec.name);
    return block(babysitPack({ state: found, doctor, settings, layout: specLayout(found, plan?.spec.specBranch), plan,
      prs: plans.specPrs(found.spec.name), sentWithHold: deps.sentWithHold, onWorkflow: deps.onWorkflow }, request.hint));
  }
  const heldHere = await deps.readHeld(projectDir);
  if ("ok" in heldHere) return `context: ${heldHere.reason}`;
  // An assigned worker's folder was brought up to date at launch, and its phase is its own.
  const origin = CONTINUING_MODES.has(request.mode) && !deps.worker ? deps.origin : undefined;
  const before = { projectDir, runner: deps.runner, plans, state: found, held: heldHere, observer: observerOf(deps), now: deps.now?.() ?? new Date() };
  const picked: PickedUp = !CONTINUING_MODES.has(request.mode) ? { state: found, held: heldHere, lines: [], elsewhere: [] }
    : pickUp(before, (state, held) => phaseInView({ state, held, ready: readySet(state, nodes) }, mode === "execute" ? request.hint : undefined), origin?.(projectDir, before.now));
  const { state, held } = picked;
  const relations = neighborhoodReport(nodes, name, projectDir, specsInFlight(held, name));
  const ready = readySet(state, nodes);
  const lifecycle = node?.status ? { status: node.status, stopped: node.status === "paused" || hasFinishedStatus(node) } : undefined;
  const common = { state, doctor, relations, ready, held, settings, lifecycle, stale: node?.meta.stale, pickedUp: picked.lines };
  if (mode !== "execute") {
    const onWorkflow = request.mode === "resume" ? deps.onWorkflow : undefined;
    const evidence = statusEvidence(plans, name, history && gitAt(projectDir, deps.runner));
    return block(resumePack({ ...common, evidence, onWorkflow, playbooks: playbooksForSpec(projectDir, state.spec), lessons: [] }));
  }
  const selected = selectExecutePhase(common, request.hint);
  if (!selected.ok) return block(unpickedPack({ ...common, playbooks: [], lessons: [] }, selected.reason, picked.elsewhere));
  const { phase } = selected.value;
  if (lifecycle?.status === "done" && namedFollowUp(phase, request.hint, plans.joined(name)?.spec.followUps)) lifecycle.stopped = false;
  listen({ spec: state.spec.name, phase: phase.id });
  const startup = deps.worker && await workerStartup(projectDir, deps.runner, deps.worker, plans, state, phase);
  if (deps.worker && deps.origin) common.pickedUp.push(...savedWork(before, [phase], deps.origin(projectDir, before.now)).lines);
  let job: PhaseWorkflow["job"] | undefined;
  const input: Omit<PackInput, "playbooks"> = { ...common, startup: startup?.text, lessons: loadProjectLessons(projectDir),
    ...(deps.worker && { sentFor: deps.worker.sentFor, answerTo: deps.worker.answerTo }),
    onJob: startup?.stopped ? undefined : (chosen) => { job = chosen; } };
  const pack = block(executeBody(projectDir, input, selected.value, picked.read));
  const saved = deps.worker && savePack(pack, wholeNotes(workerNotes(state, phase).other));
  return (job && deps.onWorkflow?.("execute", { job, pack, ...(saved && { saved }) })) ?? (saved ? wholeAnswer(saved) : pack);
}

type BoardLineDeps = Pick<ContextDeps, "env" | "now" | "worker"> & { readOnly?: boolean; table?: boolean };

export function withBoardLines(plans: PlanSource, spec: AnySpec, body: string, deps: BoardLineDeps, history?: Pick<ContextDeps, "runner"> & { dir: string }): string {
  const joined = plans.joined(spec.name);
  const lines = [
    boardLine(plans.record, joined, plans.pending),
    ...(joined && history && !deps.table ? observedReleases(gitAt(history.dir, history.runner), joined) : []),
    joined && history ? planAuthorLine(history.dir, history.runner, plans, spec.name) : undefined,
    ...(history && !deps.readOnly ? [...notKept(history, deps.env), ...displacedLines(recordPortsOf(gitAt(history.dir, history.runner), {})?.changes, spec.name)] : []),
    joined ? treeAheadLine(joined, docsOf(spec).read, !!deps.readOnly) : undefined,
  ].filter((line) => line !== undefined);
  if (history && !deps.readOnly && !deps.worker)
    lines.push(...(recordPortsOf(gitAt(history.dir, history.runner), {})?.changes?.replacements(spec.name) ?? []));
  const details = [...cardLinesFor(plans, spec.name, deps), ...sessionLinesFor(plans, spec.name, deps)];
  if (deps.worker) return [...lines, body, ...details].join("\n");
  lines.push(...details);
  return lines.length === 0 ? body : `${lines.join("\n")}\n\n${body}`;
}

// Changes that no longer fitted when they were sent: its own, and those nobody else will ask for.
function notKept({ dir, runner }: Pick<ContextDeps, "runner"> & { dir: string }, env: Env | undefined): string[] {
  const { ref } = boardWriter({ env });
  return recordPortsOf(gitAt(dir, runner), {})?.changes?.notKept(ref && crewId(ref), openSessions({ env, runner }), true) ?? [];
}

// Why the work exists, in the customer's words: the open cards that cover this spec.
function cardLinesFor(plans: PlanSource, spec: string, deps: BoardLineDeps): string[] {
  const view = recordViewOf(plans.record);
  return view ? coverLines(coveringCards(view, spec, isoDay(deps.now?.() ?? new Date())), spec) : [];
}

// Who else is on this spec, from the sessions' own documents: a review or prep takes no claim.
function sessionLinesFor(plans: PlanSource, spec: string, deps: BoardLineDeps): string[] {
  const view = recordViewOf(plans.record);
  if (!view) return [];
  const now = deps.now?.() ?? new Date();
  const planVersion = plans.joined(spec)?.spec.planVersion;
  return sessionsOnSpec(view, spec, observerOf(deps), now).map((doc) => sessionLine(doc, now, planVersion));
}

function observerOf({ env }: Pick<ContextDeps, "env">): SessionActor | undefined {
  const ref = env && ownSession(env);
  return ref && { ref, host: hostname() };
}

function packBlock(spec: string, mode: string, inferredFrom: string | undefined, body: string): string {
  const header = `<spec-pack spec="${spec}" mode="${mode}"${inferredFrom ? ' inferred="true"' : ""}>`;
  const note = inferredFrom ? `Spec inferred from ${inferredFrom}. ${CONVERSATION_FIRST} Otherwise say which spec you are working on in one line, then carry on.\n\n` : "";
  return `${header}\n${note}${body}\n</spec-pack>`;
}

function executeBody(projectDir: string, input: Omit<PackInput, "playbooks">, { phase, note }: { phase: PhaseState; note: string }, read = diskReader(input.state.spec.dir)): string {
  const references = loadPackReferences(read);
  const selection = playbooksForGuide(projectDir, references.instructions.text, phase.playbook);
  return executePack({ ...input, ...selection }, phase, note, references);
}

function settingsLine(projectDir: string, runner: ContextDeps["runner"], spec?: SpecMeta): string | undefined {
  const settings = loadSettings(projectDir, runner);
  const line = settings.file ? `Settings: ${describeSettings(settings)}` : undefined;
  if (!spec) return line;
  const ship = standingShip(spec.ship, settings.pr.ship);
  const mode = ship ? `${ship.mode} (${ship.from})` : "unset";
  return [line, "Standing ship mode: " + mode].filter(Boolean).join("\n");
}
