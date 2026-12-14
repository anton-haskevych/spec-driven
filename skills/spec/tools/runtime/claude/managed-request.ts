import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDirIn } from "../../core/git";
import { noteBody } from "../../core/handoff-note";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { defaultClaudeHome } from "../../sessions/live";
import { entryFile, readEntry } from "../codex/managed-entry-intent";
import { GENERATION } from "../writer-contract";
import { captureActiveClaude, type ClaudeEntryReceipt } from "./active-capture";
import type { StageB } from "./handoff-authority-question";
import { managedHandoff, managedPreview, type ClaudeApprovals } from "./managed-request-authority";
import { runManagedClaudePickup, validClaudePickup } from "./paired-confirm";
import { runActiveClaudeHandoff } from "./paired-handoff";

export type ClaudeManagedRequest = { request: string; step: "preview" | "confirm" } & (
  | { action: "resume"; note?: never }
  | { action: "handoff"; note?: never }
  | { action: "file-note" | "publish" | "reconcile"; note: string }
);

const invalid = { ok: false, reason: "Specify the exact request, action and step. Omit approval and identity fields." } as const;
const changed = { ok: false, reason: "Verify the active Claude pickup, installed pair and writer generation." } as const;
const uncertain = { ok: false, reason: "Preserve work. Reconcile the claim, registration and publication before retrying." } as const;

export function managedTarget(input: unknown) {
  if (!isRecord(input)) return;
  const { request, step, action, note } = input;
  if (typeof request !== "string" || (step !== "preview" && step !== "confirm")) return;
  const { mode, name: spec, hint } = parseContextRequest([request], () => true);
  if (!spec || !SPEC_NAME.test(spec) || !hint || !isPhaseId(hint) || mode !== (action === "resume" ? "resume" : "handoff")) return;
  const phase = normalizePhaseHint(hint);
  const text = request.replace(/\r?\n$/, "");
  if (text !== mode + " " + spec + " " + phase && text !== mode + " " + spec + " phase " + phase) return;
  let command: ClaudeManagedRequest;
  if (action === "resume" || action === "handoff") command = { request, step, action };
  else if ((action === "file-note" || action === "publish" || action === "reconcile")
    && typeof note === "string" && noteBody(note)) command = { request, step, action, note };
  else return;
  if (isDeepStrictEqual(input, command)) return { spec, phase, command };
}

async function pickup(command: ClaudeManagedRequest, generation: string, file: string, caller: ClaudeEntryReceipt, approvals?: ClaudeApprovals) {
  const action = command.step === "preview" ? "resume" : "confirm";
  const { source, result } = await runManagedClaudePickup({ request: command.request, cwd: caller.cwd, generation, action }, caller, approvals);
  if (!result.ok) return result;
  if (result.value.kind === "reorient") return { ok: true, value: { ...result.value,
    message: "Sync completed. Stop here and repeat the same request for fresh orientation before starting." } } as const;
  const { pack } = result.value;
  if (result.value.kind === "orientation") {
    const question = source.stageA(pack);
    return question.ok ? { ok: true, value: { kind: "orientation", question: question.value } } as const : question;
  }
  const pickup = source.confirmed();
  const orientation = readEntry(file + ".claude");
  if (!pickup || !orientation || !/^[a-f0-9]{64}$/.test(orientation)) return uncertain;
  const { receipt } = result.value;
  const ready: StageB = { pickup, receipt, orientation };
  if (!createExclusive(file + ".claude-ready", JSON.stringify(ready), crypto.randomUUID())) return uncertain;
  return { ok: true, value: { kind: "working", pack, plan: pickup.scope.confirmation.plan } } as const;
}

export async function runClaudeManagedRequest(input: unknown, approvals?: ClaudeApprovals) {
  try {
    const target = managedTarget(input);
    if (!target) return invalid;
    const { command } = target;
    const { step, action, request, note } = command;
    if (step === "confirm" && !approvals) return { ok: false, reason: "Independent controller approval unavailable." } as const;
    const active = await captureActiveClaude(AbortSignal.timeout(5_000));
    if (!active.ok) return active;
    const caller = active.value.receipt;
    const { cwd, common, ref } = caller;
    const floor = parseJson(readEntry(stateDirIn(common, "writer-floor.json")) ?? "");
    if (!isRecord(floor) || typeof floor.generation !== "string" || !GENERATION.test(floor.generation)) return changed;
    const { generation } = floor;
    const path = entryFile(gitAt(cwd, systemRunner), ref, target);
    if (!path.ok) return changed;
    const file = path.value;
    const saved = readEntry(file + ".claude-ready");
    if (action === "resume") return saved === undefined ? await pickup(command, generation, file, caller, approvals) : uncertain;
    if (!saved) return changed;
    // This cache only supplies inputs. The sender rebuilds the receipt from the successful claim,
    // and both preview and confirmation recheck the original turns against the native transcript.
    const ready: StageB = JSON.parse(saved);
    if (ready.pickup.kind !== "confirmed-resume" || !validClaudePickup(ready.pickup.scope, ready.pickup)
      || ready.orientation !== readEntry(file + ".claude") || ready.pickup.scope.generation !== generation
      || !isDeepStrictEqual({ ...ready.pickup.scope.receipt, selectionId: caller.selectionId }, caller)) return changed;
    const home = defaultClaudeHome({});
    const base = { cwd, request, generation, receipt: ready.receipt };
    const send = action === "handoff" ? { ...base, action } as const : { ...base, action, note } as const;
    const { plan, docs } = ready.pickup.scope.confirmation;
    const protection = action === "handoff" && plan === "files" && docs === "main"
      ? readEntry(file + ".handoff") === undefined ? "record" : "retry" : undefined;
    if (step === "preview") {
      const preview = managedPreview(home, ready);
      const result = await runActiveClaudeHandoff(send, preview.authority, undefined, protection);
      const question = preview.question();
      if (result.ok) return uncertain;
      return question.ok ? { ok: true, value: { kind: "proposal", question: question.value } } as const : result;
    }
    if (!approvals) return changed;
    const authority = managedHandoff(home, ready, approvals);
    const result = await runActiveClaudeHandoff(send, {
      async authorize(scope, signal) {
        const decision = await authority.authorize(scope, signal);
        return readEntry(file + ".claude-ready") === saved ? decision : changed;
      },
    }, undefined, protection);
    if (!result.ok) return result;
    return result.value === true ? { ok: true, value: { kind: "note-saved" } } as const
      : { ok: true, value: { kind: "closed", verdict: result.value } } as const;
  } catch { return uncertain; }
}

// A trusted controller preload can call this with its own approval port. Never fall through to ordinary dispatch.
export async function serveClaudeManagedRequest(approvals?: ClaudeApprovals): Promise<never> {
  const result = await runClaudeManagedRequest(parseJson(await Bun.stdin.text()), approvals);
  await Bun.write(Bun.stdout, JSON.stringify(result) + "\n");
  process.exit(result.ok ? 0 : 1);
}
