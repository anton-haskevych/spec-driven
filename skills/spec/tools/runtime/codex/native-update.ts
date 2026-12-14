import { continuePhase, type PhaseBinding } from "./phase-binding";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { systemRunner } from "../../core/run";
import { terminalWord } from "../../launch/request";
import { withManagedEdit } from "../managed-edit";
import { inspectCandidate } from "./candidate";
import { cycleReaders } from "./cycle-readers";
import { originalProof } from "./entry-recovery";
import { fileProgress } from "./file-progress";
import { codexTurn, previousTurn } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedWriterHost } from "./installed-selection";
import { joinedUpdate, stale, uncertain, type Response, type UpdateRequest } from "./joined-update";
import { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { nativeEntry, workingTurn } from "./native-execute-entry";
import { bindNativeStep } from "./native-pickup";
import type { PairedBoardDeps } from "./paired-board";
import { runPhaseNote } from "./phase-note";
export type { UpdateOutcome, UpdateRequest } from "./joined-update";

const text = (value: unknown): value is string => typeof value === "string" && !!value && terminalWord(value) && value.trim() === value;

export function validUpdate(request: UpdateRequest) {
  const { action, spec, phase, task, evidence } = request;
  return action === "update" && text(task) && (evidence === undefined || text(evidence))
    && isDeepStrictEqual(request, { action, spec, phase, task, ...(evidence && { evidence }) });
}

type Target = Pick<UpdateRequest, "spec" | "phase">;
type Source = { catalogs?: RestartCatalogs; observation?: PhaseBinding; stage?: "question" | "reply" };

async function selectProgress(target: Target, { catalogs, observation, stage }: Source) {
  const { spec, phase } = target;
  const modes = stage ? ["update"] as const : ["update", "execute", "resume"] as const;
  for (const mode of modes) {
    const step = stage ?? (mode === "resume" ? "reply" : "question");
    const bound = observation ? await continuePhase(observation, target, mode)
      : await bindNativeStep(spec, phase, step, mode, catalogs, mode === "update" ? undefined : "feedback");
    if (bound.ok) return { bound: bound.value, mode };
  }
}

export async function progressBinding(request: Target, source: Source) {
  const selected = await selectProgress(request, source);
  if (!selected) return;
  const { bound, mode } = selected;
  const { base, native, selection, holder, common, file, captured, installations, input, unchanged } = bound;
  const { cwd } = base;
  const heldEntry = nativeEntry(bound);
  if (!heldEntry) return;
  const { target, plan, op } = heldEntry;
  const runner = "runner" in bound ? bound.runner : systemRunner;
  const deps = { ...native, runner, installations, inspectCandidate, now: () => new Date().toISOString() };
  const entry = originalProof(cwd, op, deps);
  if (!entry?.current()) return;
  const scope = { selection, holder, common, request: { ...base, target, action: "update", receipt: entry.receipt } } as const;
  const turn = previousTurn(scope, file, readEntry(file + ".installed"));
  if (!turn) return;
  const worker = mode !== "update";
  const reply = captured.selectionId !== captured.originalTurn;
  if (worker) {
    if (turn !== captured.selectionId || !await workingTurn(op, captured, mode)) return;
  } else if (turn === captured.originalTurn || turn === captured.selectionId
    || reply !== (source.stage === "reply")) return;
  const active = "sessions" in bound
    ? async () => (worker || await bound.captured.completed(turn)) && await bound.current()
    : async () => await codexTurn(selection, turn) && (await bound.captured.refresh()).ok;
  const current = async () => unchanged() && entry.current() && readEntry(file + ".handoff") === undefined
    && previousTurn(scope, file, readEntry(file + ".installed")) === turn && await active();
  const ports = "sessions" in bound ? { native: bound.sessions, readHost: bound.readHost }
    : { native: managedReaders, readHost: installedWriterHost(input, bound.catalogs) };

  const binding = [captured.binding, selection.claudeRoot, selection.codexRoot, common, holder, base, turn, entry.receipt];
  const dispatch: PairedBoardDeps = "sessions" in bound
    ? { runner, readers: ports.native, env: bound.env, catalogs: bound.inventory }
    : { runner, readers: ports.native, env: process.env, ...(bound.catalogs && { catalogs: () => bound.catalogs! }) };
  return { ...bound, binding, op, target, plan, entry, current, dispatch, deps, runner, scope, ports, turn, worker };
}

async function held(request: Target, source: Source) {
  const state = await progressBinding(request, source);
  if (!state) return;
  const { scope, ports, runner, current, base, dispatch, deps } = state;
  const readers = cycleReaders(scope, { ...ports, runner, current });
  const guarded = await readers(base.cwd, "codex");
  if (!guarded.ok) return;
  return { ...state, dispatch: { ...dispatch, readers },
    deps: { ...deps, read: guarded.value.read, refreshSessions: guarded.value.refreshSessions } };
}

export async function runNativePhaseNote(request: { spec: string; phase: string; note: string | null; stage: "question" | "reply" },
  catalogs?: RestartCatalogs) {
  const { spec, phase, note, stage } = request;
  const refused = { ...stale, reason: "Preserve the note. Verify the original joined pickup and the exact replacement." };
  if (!note || (stage !== "question" && stage !== "reply")) return refused;
  const state = await held({ spec, phase }, { catalogs, stage }).catch(() => undefined);
  if (!state || state.plan.kind !== "joined" || state.base.executionPath !== join(state.selection.codexRoot, "skills/spec/SKILL.md")) return refused;
  const { base, target, binding, entry, deps, current, file, captured } = state;
  return runPhaseNote({
    cwd: base.cwd, head: base.target.head, generation: base.generation, target, binding, entry, current, recordHead: state.plan.recordHead,
    deps: { ...deps, env: process.env, now: () => new Date() },
    unchanged: () => state.unchanged() && readEntry(file + ".handoff") === undefined,
    matchesQuestion: captured.matchesQuestion, matchesAnswer: captured.matchesAnswer,
  }, note, stage);
}

type Held = NonNullable<Awaited<ReturnType<typeof held>>>;

async function fileUpdate(state: Held, request: UpdateRequest): Promise<Response> {
  const { base, target, git, file, entry, deps, captured, op } = state;
  const progress = fileProgress(git, base.cwd, target, file, entry.receipt);
  if (!progress || !request.evidence) return stale;
  const { task, evidence } = request;
  let response: Response = stale;
  let attempted = false;
  const checked = await withManagedEdit(base.cwd, op, progress.authorize(entry.proof), deps,
    () => entry.current() && progress.valid(), context => {
      const head = git.out(["rev-parse", "--verify", "HEAD"]);
      if (context.joined || context.phase !== target.phase || !head.ok || head.value !== base.target.head) return stale;
      const tick = progress.plan(task, evidence);
      if (!tick) return stale;
      const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([state.binding, captured.selectionId, task, tick.item, evidence, tick.version]), "hex");
      attempted = true;
      const applied = tick.apply(captured.selectionId, key);
      if (applied.ok) response = { ok: true, value: { kind: "updated", plan: "files", task, evidence,
        message: "Local progress saved. Commit just the task changes before the separate handoff note." } };
      return applied;
    });
  if (!checked.ok) return attempted ? uncertain : stale;
  return await state.current() ? response : uncertain;
}

export async function runNativeUpdate(input: UpdateRequest, catalogs?: RestartCatalogs, observation?: PhaseBinding): Promise<Response> {
  try {
    const request = structuredClone(input);
    if (!validUpdate(request)) return stale;
    const state = await held(request, { catalogs, observation });
    if (!state) return stale;
    return state.plan.kind === "files" ? await fileUpdate(state, request) : await joinedUpdate(state, request);
  } catch { return uncertain; }
}
