import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../claims/managed";
import { isPhaseId, normalizePhaseHint } from "../context/request";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { SPEC_NAME } from "../launch/title";
import { planWriteProblem } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import { inspectCandidate } from "../runtime/codex/candidate";
import { cycleReaders } from "../runtime/codex/cycle-readers";
import { originalProof } from "../runtime/codex/entry-recovery";
import { previousTurn } from "../runtime/codex/installed-cycle";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { installedWriterHost } from "../runtime/codex/installed-selection";
import { managedReaders } from "../runtime/codex/managed";
import { entryFile, readEntry, successFile } from "../runtime/codex/managed-entry-intent";
import { nativeEntry } from "../runtime/codex/native-execute-entry";
import { bindNativeStep } from "../runtime/codex/native-pickup";
import { editCheckout, editRefs, editRegistration } from "../runtime/managed-edit-checks";
import { resolveIdentity } from "../runtime/resolve-identity";
import { verifyWriter } from "../runtime/writer-contract";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { LOCAL_CODEX } from "./codex-scope";
import { renderFeedback } from "./managed-feedback-render";

type Target = { spec: string; phase: string };
const stale = { ok: false, reason: "unverified shared entry" } as const;

function active(target: Target, hook: Record<string, unknown>) {
  const { spec, phase } = target;
  if (typeof spec !== "string" || !SPEC_NAME.test(spec) || typeof phase !== "string" || !isPhaseId(phase)
    || normalizePhaseHint(phase) !== phase || !isDeepStrictEqual(target, { spec, phase })) return;
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  if (!own.ok || process.env.CODEX_HOME || hook.session_id !== own.value.id || hook.cwd !== realpathSync(process.cwd())) return;
  const path = entryFile(gitAt(hook.cwd, systemRunner), own.value, target);
  if (!path.ok || readEntry(path.value + ".handoff") !== undefined || !readEntry(successFile(path.value))) return;
  const intent = parseJson(readEntry(path.value) ?? "");
  const installed = parseJson(readEntry(path.value + ".installed") ?? "");
  if (!isRecord(intent) || intent.stage !== "claim" || !isRecord(installed) || installed.stage !== "ready"
    || !isDeepStrictEqual(intent.own, own.value) || intent.cwd !== hook.cwd || typeof installed.turn !== "string"
    || (hook.turn_id !== undefined && hook.turn_id !== installed.turn)) return;
  if (intent.mode === "execute" || intent.mode === "resume") return { mode: intent.mode, turn: installed.turn, file: path.value } as const;
}

async function observe(target: Target, hook: Record<string, unknown>, catalogs?: RestartCatalogs) {
  const initial = active(target, hook);
  if (!initial) return;
  const { spec, phase } = target;
  const { mode, turn, file } = initial;
  const bound = await bindNativeStep(spec, phase, mode === "execute" ? "question" : "reply", mode, catalogs);
  if (!bound.ok || bound.value.file !== file) return;
  const { base, native, git, holder, selection, common, captured, input, installations, unchanged } = bound.value;
  const { cwd, generation } = base;
  const { own } = native;
  const held = nativeEntry(bound.value);
  if (!held || turn !== captured.selectionId || hook.session_id !== own.id || hook.cwd !== cwd) return;
  const { op, plan } = held;
  if (mode === "resume" ? op.action !== "confirm" || op.orientationTurn !== captured.originalTurn || !captured.matchesAnswer("Yes, resume")
    : op.action !== "execute" || captured.originalTurn !== turn) return;
  const runner = systemRunner;
  const entry = originalProof(cwd, op, { own, holder, runner });
  if (!entry) return;
  const request = { ...base, target: held.target, action: "feedback", receipt: entry.receipt } as const;
  const scope = { selection, holder, common, request };
  const pinned = () => unchanged() && entry.current() && readEntry(file + ".handoff") === undefined
    && previousTurn(scope, file, readEntry(file + ".installed")) === turn;
  if (!pinned()) return;
  const readers = cycleReaders(scope, {
    runner, native: managedReaders, readHost: installedWriterHost(input, bound.value.catalogs),
    current: async () => pinned() && (await captured.refresh()).ok,
  });
  const current = await readers(cwd, "codex");
  if (!current.ok) return;
  return withWorkspaceLease<{ response?: string }>(cwd, runner, async verifyLease => {
    const verify = (): Result<true> => pinned() ? verifyWriter({
      projectDir: cwd, own, runner, installations, inspectCandidate, verifyLease,
    }, generation) : stale;
    if (!verify().ok) return stale;
    const fresh = await current.value.read();
    if (!fresh.ok) return stale;
    const inputs = fresh.value;
    const { plans } = inputs;
    const folder = resolveSpec(cwd, spec);
    if (typeof folder === "string" || plans.pending || planWriteProblem(cwd, plans, spec)
      || plans.isJoined(spec) !== (plan.kind === "joined") || (plans.record.kind === "read" && !plans.record.live)) return stale;
    const phases = plans.state(folder).phases.filter(row => row.id === phase);
    const [selected] = phases;
    const view = recordViewOf(plans.record);
    if (phases.length !== 1 || !selected || (entry.receipt.registration.kind === "skipped"
      && view?.version(sessionDocPath(own)) !== undefined)) return stale;
    const claim = await previewClaim(cwd, { action: "release", spec, phase }, {
      own, holder, runner, read: async () => fresh, verifyLease: verify, now: () => new Date().toISOString(),
    });
    if (!claim.ok || !entry.proof.matchesClaim(claim.value) || !editRefs(git, inputs, held.target, base.target.head)
      || !(await captured.refresh()).ok
      || !editCheckout(git, cwd, held.target, base.target.head, inputs, holder)
      || !editRegistration(git, cwd, held.target, own, holder, entry.receipt.registration, view)
      || !verify().ok) return stale;
    const response = renderFeedback(hook, { git, runner, cwd, folder, phase: selected, head: held.target.head, binding: entry.receipt.binding });
    return verifyLease().ok && pinned() ? { ok: true, value: { response } } : stale;
  });
}

export async function managedEditFeedback(target: Target, input: unknown, catalogs?: RestartCatalogs): Promise<string | undefined> {
  try {
    if (!isRecord(input) || input.agent_id != null || input.tool_name !== "apply_patch"
      || (input.hook_event_name !== "PreToolUse" && input.hook_event_name !== "PostToolUse")) return;
    const result = await observe(structuredClone(target), structuredClone(input), catalogs);
    if (result?.ok) return result.value.response;
  } catch { return; }
}
