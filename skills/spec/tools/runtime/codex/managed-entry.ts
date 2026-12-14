import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import type { Reservation } from "../../claims/managed";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import type { PickupRequest } from "../../commands/managed-pickup";
import { managedPack, type ManagedPack } from "../../context/managed-pack";
import { freshNotes } from "../../commands/managed-pickup-fresh";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { planShapeOf } from "../../plan/plan-diff";
import { noticePlanChange, planMemoryForSession } from "../../plan/plan-version";
import { readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { recordViewOf } from "../../record/read";
import type { RecordView } from "../../record/view";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { managedClaude } from "../claude/managed";
import { sameSession } from "../identity";
import type { SessionRef } from "../sessions";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { successEvidence, type EntryReceipt } from "./entry-success";
import { managedReaders } from "./managed";
import { entryTips, registerEntry, takeEntryClaim, type Attempt } from "./managed-entry-claim";
import { pendingIntent, rememberEntry, validOperation, type EntryOperation, type Intent } from "./managed-entry-intent";
import { installedPair, type OwnershipEntryRequest } from "./ownership-entry";

export type ManagedEntryRequest = Omit<OwnershipEntryRequest, "operation"> & { operation: EntryOperation; expectedOwn?: SessionRef };

type Ready = Extract<ManagedPack, { kind: "ready" }>;
type Entry = Extract<ManagedPack, { kind: "orientation" }> | (Ready & {
  receipt: EntryReceipt;
  intent: Intent;
  expected: Reservation;
  registration: EntryReceipt["registration"];
});
export type ManagedEntryResult = Result<Entry> & { partialClaim?: Reservation };

interface EntryDeps {
  claims: OwnershipDeps;
  board: ManagedBoardDeps;
  expectedOwn?: SessionRef;
}

const invalid = { ok: false, reason: "select shared execution, generation and exact pickup action with separate resume confirmation" } as const;
const uncertain = { ok: false, reason: "shared entry interrupted, reconcile the claim and board before continuing" } as const;

async function startExecution(
  attempt: Attempt, pickup: Ready, op: EntryOperation, board: ManagedBoardDeps,
): Promise<ManagedEntryResult> {
  const { cwd, target, intent } = attempt;
  const settings = loadSettings(cwd);
  if (target.docs !== settings.docs) return { ok: false, reason: "documentation policy changed" };
  const taken = await takeEntryClaim(attempt);
  if (!taken.ok) return { ok: false, reason: "reconcile claim before editing. " + taken.reason };
  const expected = taken.value;
  try {
    let registration: EntryReceipt["registration"];
    if (target.docs === "branch" || !settings.board.record) {
      registration = { kind: "skipped", reason: target.docs === "branch" ? "branch" : "board-off" };
    } else {
      const registered = await registerEntry(attempt, expected, op.generation, board);
      if (!registered.ok) return { ok: false, partialClaim: expected,
        reason: "claim taken, reconcile registration and ownership before editing. " + registered.reason };
      registration = { kind: "registered", sha: registered.value };
    }
    const entry = { ...pickup, intent, expected, registration };
    const { receipt, local } = successEvidence(cwd, op, entry, attempt.claims);
    const saved = await withWorkspaceLease<true>(cwd, attempt.claims.runner, async (verify) => {
      const writer = attempt.claims.verifyWriter(verify);
      if (!writer.ok) return writer;
      return verify().ok && pendingIntent(intent) && createExclusive(local.file, local.text, crypto.randomUUID())
        ? { ok: true, value: true } : uncertain;
    });
    return saved.ok ? { ok: true, value: { ...entry, receipt } } : { ...saved, partialClaim: expected };
  } catch {
    return { ...uncertain, partialClaim: expected };
  }
}

interface Reader { own: SessionRef; cwd: string; originKey: string }

export function qualifiedNotice({ own, cwd, originKey }: Reader, plan: JoinedPlan, dir?: string) {
  const { name, joinedAt, joinedFrom } = plan.spec;
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([cwd, originKey, name, joinedAt, joinedFrom]), "hex");
  return noticePlanChange(planMemoryForSession(own, dir), "joined/" + key, planShapeOf(plan));
}

function entryNotice(own: SessionRef, intent: string, view: RecordView) {
  try {
    const saved = parseJson(intent);
    if (!isRecord(saved) || !isRecord(saved.target) || typeof saved.target.spec !== "string" || typeof saved.cwd !== "string") return;
    const pin = saved.confirmation ?? saved.syncPin ?? saved.execute ?? saved.resume;
    if (!isRecord(pin) || pin.plan !== "joined" || typeof pin.originKey !== "string" || view.tip.kind !== "at"
      || pin.recordHead !== view.tip.sha) return;
    const plan = readWritablePlan(view, saved.target.spec);
    if (plan) return qualifiedNotice({ own, cwd: saved.cwd, originKey: pin.originKey }, plan);
  } catch { return "Plan history unavailable for this session. Review the current plan."; }
}

export async function enterManaged(cwd: string, input: EntryOperation, deps: EntryDeps): Promise<ManagedEntryResult> {
  try {
    const op = structuredClone(input);
    if (!validOperation(op)) return invalid;
    const { action, target } = op;
    const { claims, board } = deps;
    const actor = structuredClone({ own: claims.own, holder: claims.holder });
    if (deps.expectedOwn !== undefined && !sameSession(deps.expectedOwn, actor.own))
      return { ok: false, reason: "initiating session changed since managed selection" };
    const request: PickupRequest = action === "execute" ? { ...target, mode: "execute" }
      : { ...target, mode: "resume", confirmation: op.confirmation };
    let observed: Pick<Attempt, "tips" | "view" | "notes"> | undefined;
    const pickup = await managedPack(cwd, request, claims, (next, { state, phase }, inputs) => {
      observed = {
        tips: entryTips(inputs), view: recordViewOf(inputs.plans.record),
        notes: next.fresh ? freshNotes(state.spec.dir, phase) : undefined,
      };
    });
    if (!pickup.ok) return pickup;
    if (!observed || (action === "resume") !== (pickup.value.kind === "orientation")
      || !isDeepStrictEqual(actor, { own: claims.own, holder: claims.holder })
      || !isDeepStrictEqual(actor.own, board.own)) return invalid;
    const intent = await rememberEntry(cwd, op, pickup.value, claims, observed.view);
    if (!intent.ok) return intent;
    const result: ManagedEntryResult = pickup.value.kind === "orientation" ? { ok: true, value: pickup.value }
      : await startExecution({ cwd, target, ...observed, intent: intent.value, claims }, pickup.value, op, board);
    if (result.ok && deps.expectedOwn && actor.own.source.runtime === "codex" && observed.view) {
      const notice = entryNotice(actor.own, intent.value.text, observed.view);
      if (notice) result.value.pack = result.value.pack.replace("\n", () => "\n" + notice + "\n");
    }
    return result;
  } catch { return uncertain; }
}

type EntryReaders = Pick<Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"],
  "own" | "holder" | "read" | "refreshSessions">;

export function entryDependencies(cwd: string, generation: string, readers: EntryReaders,
  ports: Pick<ManagedBoardDeps, "installations" | "env" | "runner" | "readClaudeInitiator">): EntryDeps {
  const { own, holder, read, refreshSessions } = readers;
  const writer = { projectDir: cwd, own, ...ports, inspectCandidate };
  return {
    claims: {
      own, holder, read, runner: ports.runner, now: () => new Date().toISOString(),
      verifyWriter: verifyLease => verifyWriter({ ...writer, verifyLease }, generation),
    },
    board: { ...writer, refreshSessions, now: () => new Date() },
  };
}

export async function runManagedEntry(input: ManagedEntryRequest, readers = managedReaders): Promise<ManagedEntryResult> {
  try {
    const request = structuredClone(input);
    const { cwd, runtime, operation } = request;
    if (!validOperation(operation)) return invalid;
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await readers(cwd, runtime);
    if (!native.ok) return native;
    const deps = entryDependencies(cwd, operation.generation, native.value, {
      installations: pair.value, runner: systemRunner, env: process.env,
      readClaudeInitiator: () => managedClaude({
        runner: systemRunner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
      }, true),
    });
    return await enterManaged(cwd, operation, { ...deps, expectedOwn: request.expectedOwn });
  } catch { return uncertain; }
}
