import { planProblem } from "../plan/progress";
import type { WorkerReservation } from "../crew/worker-ownership";
import { workerStartup } from "../context/worker-startup";
import { retainResult } from "../context/worker-result";
import { workerNotes, wholeNotes } from "../context/in-flight";
import { hostname } from "node:os";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { projectGuidance } from "../context/project-guidance";
import { renderStatusTable } from "../context/status-table";
import { findSpecs, type SpecFolder } from "../core/spec-folders";
import { diskReader, type PhaseState, firstOpenPhase, loadSpecStateFromFiles } from "../core/spec-state";
import { planShapeOf } from "../plan/plan-diff";
import { noticePlanChange, planMemoryFor, type PlanMemory } from "../plan/plan-version";
import { readPlansAt, type PlanReadDeps, type PlanSource } from "../plan/read-plans";
import { boardLine, treeAheadLine } from "../context/board-lines";
import { planAuthorLine } from "../context/plan-author";
import { babysitPack } from "../context/babysit-pack";
import { specLayout } from "../pr/groups";
import { executePack, resumePack, type PackInput } from "../context/packs";
import { neighborhoodReport } from "./graph";
import { hasFinishedStatus, loadNodes } from "../graph/nodes";
import { readySet } from "../ready/ready-set";
import { loadProjectLessons } from "../lessons/project-ledger";
import { doctorReport } from "./doctor";
import { playbooksForGuide, playbooksForSpec } from "../playbook/playbooks";
import { describeSettings, loadSettings } from "../playbook/settings";
import type { ContextRequest } from "../context/request";
import { specsInPlay } from "../context/infer-spec";
import { systemRunner } from "../core/run";
import { heldByOthers, type HeldRead } from "../claims/live";
import { claimEvidence } from "../crew/claim-evidence";
import { systemCrewDeps } from "../crew/deps";
import { workerReaders } from "./crew/worker-readers";
import { specsInFlight } from "../context/held-phases";
import { defaultClaudeHome } from "../sessions/live";
import { systemClaimsHere, type ClaimsHereReader } from "../context/claims-here";
import { loadPackReferences } from "../context/references";
import { exactPhase, selectExecutePhase } from "../context/select-phase";
import { coverLines, coveringCards } from "../cards/cover";
import type { Env } from "../core/env";
import { sessionLine, sessionsOnSpec } from "../sessions/list";
import { claudeSessionRef } from "../sessions/session-doc";
import type { SessionRef } from "../runtime/sessions";
import { recordViewOf } from "../record/read";
import { pilotSteps, planningPilot } from "../runtime/workflow-capabilities";
import { planningBody } from "../context/planning";

const DOCTOR_LINES = 6;
const PACK_MODES = new Set(["resume", "status", "execute", "route", "babysit"]);
const INFERRING_MODES = new Set(["resume", "status", "execute"]);
const CONVERSATION_FIRST = "If this conversation already resumed or executed another spec, use that one instead (re-run `spec.ts context <mode> <that spec>`).";
const NOTHING_HERE = "No spec named, and nothing in this tree points at one (no claim here, no changed spec files).";
const APPLY_TOP_READY =
  "If this conversation already resumed or executed a spec, use that one. Otherwise run `spec.ts board ready --for me --json --local` (your work and unowned work), take its top row (focus specs rank first) and run its `next` sub-command for that spec (with the phase for execute) in this session. Say so in one line, `<next> <spec> [<phase>] — <title>`, under `Say if wrong:`.";

export type HeldReader = (projectDir: string) => HeldRead | Promise<HeldRead>;

export interface ContextDeps extends PlanReadDeps {
  localPlans?: PlanSource;
  unavailableClaims?: string;
  readHeld: HeldReader;
  readClaimsHere: ClaimsHereReader;
  observer?: SessionRef;
  env?: Env;
  now?: () => Date;
  memory?: PlanMemory;
  worker?: WorkerReservation;
  inlineReferences?: true;
}

export function systemContextDeps(): ContextDeps {
  const memory = planMemoryFor(process.env);
  return {
    runner: systemRunner,
    readHeld: (projectDir) => heldByOthers(projectDir, { runner: systemRunner, claudeHome: defaultClaudeHome(), env: process.env,
      evidence: (commonDir, claims) => claimEvidence(systemCrewDeps(workerReaders), commonDir, claims) }),
    readClaimsHere: systemClaimsHere,
    env: process.env,
    ...(memory ? { memory } : {}),
  };
}

export async function contextPack(
  projectDir: string,
  request: ContextRequest & { inferredFrom?: string },
  deps: ContextDeps = systemContextDeps(),
): Promise<string> {
  if (deps.workflow && request.name !== deps.workflow.spec) return "";
  if (deps.workflow?.mode === "review") {
    if (request.mode !== "review" || request.hint) return "";
    const specs = findSpecs(projectDir, deps.workflow.spec);
    const spec = specs.length === 1 ? specs[0] : undefined;
    if (!spec) return "";
    const state = loadSpecStateFromFiles(spec);
    if (!state.phases.length || state.phases.some((phase) => !phase.entry?.trim())) return "";
    const phase = firstOpenPhase(state);
    return packBlock(spec.name, request.mode, undefined, [
      pilotSteps(deps.workflow), projectGuidance(relative(projectDir, spec.dir), (file) => existsSync(join(projectDir, file))),
      settingsLine(projectDir), phase ? `First open phase: ${phase.pointer}` : "All phases done.",
      renderStatusTable(state),
    ].filter(Boolean).join("\n\n"));
  }
  if (deps.workflow && planningPilot(deps.workflow)) {
    if (request.mode !== deps.workflow.mode || request.hint) return "";
    return packBlock(deps.workflow.spec, request.mode, undefined, planningBody(projectDir, deps.workflow));
  }
  if (!PACK_MODES.has(request.mode) && !(deps.localPlans && ["review", "update", "handoff"].includes(request.mode))) return "";
  const target = request.name ? { name: request.name, hint: request.hint, inferredFrom: request.inferredFrom } : inferContextTarget(projectDir, request, deps);
  if (typeof target === "string") return target;
  return specPack(projectDir, { ...request, hint: target.hint }, target, deps);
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

async function specPack(projectDir: string, request: ContextRequest, target: { name: string; inferredFrom?: string }, deps: ContextDeps): Promise<string> {
  const { name, inferredFrom } = target;
  const specs = findSpecs(projectDir, name);
  if (specs.length !== 1 || !specs[0]) return "";

  const plans = deps.localPlans ?? readPlansAt(projectDir, deps, deps.now?.() ?? new Date());
  if (request.mode === "status") {
    const problem = planProblem(plans, specs);
    if (problem) return "Status unavailable: " + problem;
  }
  const state = plans.state(specs[0]);
  const hasLedger = existsSync(join(state.spec.dir, "ledger", "INDEX.md"));
  if (deps.worker && !hasLedger) return "Stop: missing ledger/INDEX.md. Check the spec layout before proceeding.";
  if (!state.hasProgress || (!hasLedger && (!deps.localPlans || request.mode === "execute"))) return "";

  const selected = deps.workflow?.phase ? exactPhase(state.phases, deps.workflow.phase) : undefined;
  if (deps.workflow && !selected?.entry) return "";
  if (deps.workflow && request.mode === "status") return packBlock(name, "status", undefined, renderStatusTable(state));
  const nodes = loadNodes(projectDir, plans);
  const doctor = hasLedger
    ? doctorReport(projectDir, name, deps.runner, { nodes, plans, readOnlyBoard: !!deps.workflow || !!deps.localPlans }).split("\n").slice(0, DOCTOR_LINES).join("\n")
    : "Ledger unavailable in this view. Validate in the working checkout.";
  const mode = request.mode === "route" ? "resume" : request.mode;
  const history = request.name && !deps.workflow ? { dir: projectDir, runner: deps.runner } : undefined;
  const block = (body: string) => packBlock(state.spec.name, mode, inferredFrom, withBoardLines(plans, state.spec, body, deps, history));
  if (mode === "babysit") return block(babysitPack({ state, doctor, settings: settingsLine(projectDir), layout: specLayout(state, plans.joined(state.spec.name)?.spec.specBranch) }, request.hint));
  const held = await deps.readHeld(projectDir);
  if ("ok" in held) return `context: ${held.reason}`;
  const relations = neighborhoodReport(nodes, state.spec.name, projectDir, specsInFlight(held, state.spec.name));
  const ready = readySet(state, nodes);
  const settings = settingsLine(projectDir);
  const node = nodes.get(state.spec.name);
  const lifecycle = node?.status ? { status: node.status, stopped: node.status === "paused" || hasFinishedStatus(node) } : undefined;
  const common = { state, doctor, relations, ready, held, settings, lifecycle, stale: node?.meta.stale, workflow: deps.workflow, unavailableClaims: deps.unavailableClaims };
  let body: string;
  if (mode === "execute") {
    const picked = selectExecutePhase(common, selected?.id ?? request.hint);
    if (!picked.ok) body = picked.reason;
    else {
      const { phase } = picked.value;
      const startup = deps.worker && await workerStartup(projectDir, deps.runner, deps.worker, plans, state, phase);
      const input = { ...common, startup, inlineReferences: deps.inlineReferences, lessons: loadProjectLessons(projectDir) };
      body = executeBody(projectDir, input, picked.value);
      if (deps.worker) return retainResult(block(body), wholeNotes(workerNotes(state, phase).other));
    }
  } else body = resumePack({ ...common, playbooks: playbooksForSpec(projectDir, state.spec, selected?.playbook), lessons: [] });
  if (!deps.workflow) return block(body);
  const guidance = projectGuidance(relative(projectDir, state.spec.dir), (file) => existsSync(join(projectDir, file)));
  const steps = plans.isJoined(name) ? "Joined plan is read-only. Stop before edits." : pilotSteps(deps.workflow);
  return block([steps, guidance, body].join("\n\n"));
}

type BoardLineDeps = Pick<ContextDeps, "workflow" | "env" | "memory" | "now" | "observer" | "worker"> & { readOnly?: boolean };

export function withBoardLines(plans: PlanSource, spec: SpecFolder, body: string, deps: BoardLineDeps, history?: Pick<ContextDeps, "runner"> & { dir: string }): string {
  const { memory } = deps;
  const joined = plans.joined(spec.name);
  const lines = [
    boardLine(plans.record, joined, plans.pending),
    joined && memory ? noticePlanChange(memory, spec.name, planShapeOf(joined)) : undefined,
    joined && history ? planAuthorLine(history.dir, history.runner, plans, spec.name) : undefined,
    joined ? treeAheadLine(joined, diskReader(spec.dir), !!deps.readOnly || !!deps.workflow || !!deps.observer) : undefined,
  ].filter((line) => line !== undefined);
  const details = [...cardLinesFor(plans, spec.name), ...sessionLinesFor(plans, spec.name, deps)];
  if (deps.worker) return [...lines, body, ...details].join("\n");
  lines.push(...details);
  return lines.length === 0 ? body : `${lines.join("\n")}\n\n${body}`;
}

// Why the work exists, in the customer's words: the open cards that cover this spec.
function cardLinesFor(plans: PlanSource, spec: string): string[] {
  const view = recordViewOf(plans.record);
  return view ? coverLines(coveringCards(view, spec), spec) : [];
}

// Who else is on this spec, from the sessions' own documents: a review or prep takes no claim.
function sessionLinesFor(plans: PlanSource, spec: string, deps: BoardLineDeps): string[] {
  const view = recordViewOf(plans.record);
  if (!view) return [];
  const now = deps.now?.() ?? new Date();
  const own = deps.observer ?? (deps.env ? claudeSessionRef(deps.env) : undefined);
  const planVersion = plans.joined(spec)?.spec.planVersion;
  return sessionsOnSpec(view, spec, own && { ref: own, host: hostname() }, now).map((doc) => sessionLine(doc, now, planVersion));
}

function packBlock(spec: string, mode: string, inferredFrom: string | undefined, body: string): string {
  const header = `<spec-pack spec="${spec}" mode="${mode}"${inferredFrom ? ' inferred="true"' : ""}>`;
  const note = inferredFrom ? `Spec inferred from ${inferredFrom}. ${CONVERSATION_FIRST} Otherwise say which spec you are working on in one line, then carry on.\n\n` : "";
  return `${header}\n${note}${body}\n</spec-pack>`;
}

function executeBody(projectDir: string, input: Omit<PackInput, "playbooks">, { phase, note }: { phase: PhaseState; note: string }): string {
  const references = loadPackReferences(diskReader(input.state.spec.dir));
  const selection = playbooksForGuide(projectDir, references.instructions.text, phase.playbook);
  return executePack({ ...input, ...selection }, phase, note, references);
}

function settingsLine(projectDir: string): string | undefined {
  const settings = loadSettings(projectDir);
  return settings.file ? `Settings: ${describeSettings(settings)}` : undefined;
}
