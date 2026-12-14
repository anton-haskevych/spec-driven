import { pickupOffer } from "../pickup-offer";
import { resumeChoice } from "../resume-choice";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { openQuestionOn } from "../../questions/on-phase";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { originalProof } from "./entry-recovery";
import { entryMarker, receiptKey } from "./entry-success";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../../board/load";
import { claimOriginKey } from "../../claims/managed-store";
import { previewPickup } from "../../commands/managed-pickup";
import { renderStatusTable } from "../../context/status-table";
import type { Env } from "../../core/env";
import { gitAt, gitCommonDir } from "../../core/git";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { loadSettings } from "../../playbook/settings";
import { pickupSource } from "./native-execute-entry";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { recordViewOf } from "../../record/read";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSession } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import { writerRequirements } from "../writer-participation";
import { cycleReaders } from "./cycle-readers";
import { enterManaged, entryDependencies } from "./managed-entry";
import { entryFile, pendingIntent, readEntry, rememberEntry, successFile, type EntryOperation } from "./managed-entry-intent";
import { resolveManagedTarget } from "./managed-target";
import { installedPair } from "./ownership-entry";
import { unchangedClaims } from "./paired-operations-scope";
import type { WriterProjectEvidence } from "./writer-pair";

type Binding = Parameters<typeof cycleReaders>[0];
type Readers = Parameters<typeof cycleReaders>[1];
export interface PhasePickup extends Readers {
  env: Env;
  cwd(): string;
  inputs: RuntimeBoardInputs;
  project: WriterProjectEvidence;
  generation: string;
  originalTurn: string;
  binding: string;
  matchesRequest(text: string): boolean;
  matchesQuestion(text: string): boolean;
  matchesAnswer(text: string): boolean;
  readReply?(): Promise<string | undefined>;
}

const held = { ok: false, reason: "Verify the original request, paired writers and published checkout before pickup." } as const;

function requestFor(args: string[], scope: Binding, turn: PhasePickup) {
  const { selection, request: { action, executionPath, target } } = scope;
  const { originalTurn, generation, binding } = turn;
  const mode = action === "confirm" ? "resume" : action;
  if (selection.runtime !== "codex" || selection.own.source.runtime !== "codex" || !generation || !binding
    || !originalTurn.trim() || !selection.selectionId.trim() || (mode !== "resume" && mode !== "execute")
    || (selection.selectionId === originalTurn) !== (action !== "confirm")
    || args[0] !== mode || args[1] !== target.spec || args.length > 3 || (args.length === 3 && args[2] !== target.phase)) return;
  const canonical = executionPath === join(selection.codexRoot, "skills/spec/SKILL.md");
  if (!canonical && executionPath !== join(selection.codexRoot, "skills/spec-" + mode + "/SKILL.md")) return;
  return canonical ? args.join(" ") : args.slice(1).join(" ");
}

async function inspectPhase(args: string[], scope: Binding, turn: PhasePickup, selected?: string) {
  const { selection, common, holder, request: { target } } = scope;
  const { cwd, own } = selection;
  const request = requestFor(args, scope, turn);
  if (!request) return;
  const { inputs, project, env } = turn;
  const sources = [LOCAL_CODEX, CLAUDE_CODE_SOURCE];
  const identity = resolveIdentity({ env, sources });
  if (turn.cwd() !== cwd || !identity.ok || env.CODEX_HOME || !sameSession(identity.value, own) || inputs.currentPath !== cwd
    || project.currentPath !== cwd || project.holder.host !== holder.host || project.holder.user !== holder.user) return;
  const inventory = { ...project, own, snapshot: inputs.snapshot };
  if (!unchangedClaims(project, inputs) || !writerRequirements(inventory, sources.map(source => ({ source }))).ok) return;
  const git = gitAt(cwd, turn.runner);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const dir = gitCommonDir(git);
  const origin = claimOriginKey(git);
  if (!root.ok || root.value !== cwd || !dir.ok || dir.value !== common || !origin.ok || !origin.value) return;
  const path = entryFile(git, own, target);
  if (!path.ok) return;
  const file = path.value;
  const empty = () => [file, successFile(file), file + ".installed", file + ".handoff"].every(p => readEntry(p) === undefined);
  if (!empty() || !turn.matchesRequest(request)) return;
  const actor = { own, holder, originKey: origin.value };
  const choice = resolveManagedTarget(selected ? [...args, selected] : args, inputs, actor);
  if (!choice.ok || choice.value.spec !== target.spec || choice.value.phase !== target.phase
    || choice.value.ownership !== "unclaimed") return;
  const joined = inputs.plans.joined(target.spec);
  if (joined && (target.docs !== "main" || openQuestionOn(joined, target.phase))) return;
  const inspected = previewPickup({ ...actor, git, cwd }, target, inputs);
  if (!inspected || !await turn.current() || turn.cwd() !== cwd || !empty()) return;
  return { ...inspected, inputs, empty, choice: choice.value };
}

async function ready(scope: Binding, turn: PhasePickup, op: EntryOperation, deps: ReturnType<typeof entryDependencies>) {
  const { selection, holder } = scope;
  const { own, cwd, selectionId } = selection;
  const result = await enterManaged(cwd, op, { ...deps, expectedOwn: own });
  if (!result.ok) return result;
  if (result.value.kind !== "ready") return held;
  const { receipt, intent, mode } = result.value;
  const savedIntent = parseJson(intent.text);
  const plan = isRecord(savedIntent) && pickupSource(savedIntent)?.plan.kind;
  if (!plan || turn.inputs.plans.isJoined(op.target.spec) !== (plan === "joined")) return held;
  const skip = op.target.docs === "branch" ? "branch" : !loadSettings(cwd).board.record ? "board-off" : undefined;
  if (mode !== (op.action === "execute" ? "execute" : "resume") ||
    (skip ? receipt.registration.kind !== "skipped" || receipt.registration.reason !== skip : receipt.registration.kind !== "registered")) return held;
  const request = { target: op.target, generation: op.generation, action: "feedback", receipt } as const;
  const marker = intent.file + ".installed";
  const saved = await withWorkspaceLease<true>(cwd, turn.runner, async verify => {
    if (!(await deps.board.refreshSessions()).ok || !await turn.current() || turn.cwd() !== cwd
      || !deps.claims.verifyWriter(verify).ok || !pendingIntent(intent) || readEntry(intent.file + ".handoff") !== undefined) return held;
    const entry = originalProof(cwd, op, { own, holder, runner: turn.runner });
    if (!entry?.current() || !isDeepStrictEqual(entry.receipt, receipt)) return held;
    const text = entryMarker({ ...scope, request }, intent.file, selectionId, "ready", receiptKey(receipt));
    return text && verify().ok && changeIfUnchanged(marker, undefined, text) ? { ok: true, value: true } : held;
  });
  return saved.ok ? { ok: true, value: { ...result.value, plan, selectedPhase: op.target.phase } } as const : held;
}

async function start(scope: Binding, turn: PhasePickup, phase: Inspected) {
  const { request: { target, action }, selection: { cwd } } = scope;
  const { preview, inputs, empty } = phase;
  const { confirmation } = preview;
  if (!confirmation || (action !== "execute" && action !== "confirm")) return held;
  const guarded = await cycleReaders(scope, {
    ...turn, current: async () => turn.cwd() === cwd && await turn.current() && turn.cwd() === cwd,
  })(cwd, "codex");
  if (!guarded.ok || !empty()) return held;
  const pair = installedPair(scope.selection);
  if (!pair.ok || !(await guarded.value.refreshSessions()).ok) return held;
  const deps = entryDependencies(cwd, turn.generation, guarded.value, {
    runner: turn.runner, env: turn.env, installations: pair.value,
  });
  const op = { shared: true, generation: turn.generation, target } as const;
  if (action === "execute") return ready(scope, turn, { ...op, action }, deps);
  const resume = { ...op, orientationTurn: turn.originalTurn };
  const first = await rememberEntry(cwd, { ...resume, action: "resume" }, preview, {
    ...deps.claims, verifyWriter: verify => empty() ? deps.claims.verifyWriter(verify) : held,
  }, recordViewOf(inputs.plans.record));
  if (!first.ok) return first;
  return ready(scope, turn, { ...resume, action, confirmed: true, confirmation }, deps);
}

type Inspected = NonNullable<Awaited<ReturnType<typeof inspectPhase>>>;

function orientation(scope: Binding, turn: PhasePickup, phase: Inspected) {
  const { preview, choice, state } = phase;
  const { selection, common, request: { executionPath, target } } = scope;
  const { spec, phase: id, branch, head } = target;
  const { cwd, revision, claudeRoot, codexRoot } = selection;
  const offer = pickupOffer(common, selection.own, turn.originalTurn, [turn.binding, turn.generation,
    common, executionPath, revision, claudeRoot, codexRoot, choice, preview.confirmation, state, preview.note]);
  const question = [
    "Resume " + spec + " phase " + id + " on " + JSON.stringify(branch) + " at " + head + " in " + JSON.stringify(cwd) + "?",
    "This will claim the phase on origin and start shared execution.",
  ].join("\n\n");
  const status = "Stage A · " + spec + " phase " + id + " · " + branch + " at " + head + "\n" + renderStatusTable(state);
  return { offer, value: { kind: "orientation", status, note: preview.note, question } } as const;
}

type Proposal = { offer: ReturnType<typeof pickupOffer>; question: string };

export async function choosePhase(args: string[], scope: Binding, turn: PhasePickup, proposal: Proposal) {
  const { request, selection } = scope;
  const { target } = request;
  const { offer, question } = proposal;
  const text = await turn.readReply?.();
  if (request.action !== "confirm" || !text || !turn.matchesAnswer(text) || !turn.matchesQuestion(question)
    || !offer.current()) return held;
  const selected = resumeChoice(text, target.phase);
  if (!selected || (selected !== target.phase && args.length !== 2)) return held;
  const next = { ...scope, request: { ...request, target: { ...target, phase: selected } } };
  const chosen = await inspectPhase(args, next, turn, selected !== target.phase ? selected : undefined);
  if (!chosen || !chosen.preview.confirmation || !offer.current()) return held;
  const pinned = offer.select([turn.binding, selection.selectionId, selected, text]);
  if (!pinned) return held;
  return start(next, { ...turn, current: async () => pinned() && await turn.current() && pinned()
    && turn.matchesAnswer(text) && turn.matchesQuestion(question) }, chosen);
}

export async function runPhasePickup(argv: readonly string[], binding: Binding, port: PhasePickup) {
  try {
    const scope = structuredClone(binding);
    const turn: PhasePickup = {
      ...port, env: { ...port.env }, cwd: () => port.cwd(), current: () => port.current(),
      native: port.native, readHost: port.readHost, matchesRequest: text => port.matchesRequest(text),
      matchesQuestion: text => port.matchesQuestion(text), matchesAnswer: text => port.matchesAnswer(text),
    };
    const phase = await inspectPhase([...argv], scope, turn);
    if (!phase) return held;
    if (scope.request.action === "execute") return await start(scope, turn, phase);
    const { offer, value } = orientation(scope, turn, phase);
    if (scope.request.action === "resume") return offer.show() ? { ok: true, value } as const : held;
    return await choosePhase([...argv], scope, turn, { offer, question: value.question });
  } catch { return held; }
}
