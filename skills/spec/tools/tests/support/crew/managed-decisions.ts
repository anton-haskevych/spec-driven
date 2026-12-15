import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../../../claims/atomic-file";
import { gitAt, gitCommonDir, stateDirIn } from "../../../core/git";
import type { Result } from "../../../core/result";
import { validateRecordDoc } from "../../../plan/kinds";
import { answerPlan } from "../../../questions/plans";
import { isPlainObject } from "../../../record/document";
import { writeRecord } from "../../../record/write";
import { withWorkspaceLease, type VerifyLease } from "../../../workspaces/coordination";
import { deliver, readReceipt, retire, runReceipt, stageNotice } from "./decision-notice";
import { choiceFor, validTime, WINDOW_MS, type DecisionPorts, type DecisionReport, type Resolution } from "./intervention";
import { inspectCrew, type CrewCheck } from "./managed-check";
import type { ManagedCheckPorts, ManagedTickContext, ManagedTickEvidence } from "./managed-tick";
import { pendingDecisions, type WorkerQuestion } from "./managed-worker-question";
import { reservationDocument } from "../../../crew/reservations-document";
import { workerAuthority } from "../../../crew/worker-authority";
import type { WorkerHandle } from "../../../crew/worker-ownership";

type Held = Exclude<CrewCheck["workers"][number], { kind: "reconcile" }>;
type Ports = ManagedCheckPorts & { decisions: DecisionPorts };
type Action = Resolution | Extract<ReturnType<typeof stageNotice>, { file: string }>;
const stale = { ok: false, reason: "crew decision changed" } as const;
const reconcile = { kind: "reconcile" } as const;

async function refresh(ctx: ManagedTickContext, ports: Ports, row: Held, verify: VerifyLease) {
  let fresh: ManagedTickEvidence | undefined;
  const read = workerAuthority(ctx.expected, ports.read, evidence => {
    if (evidence.state !== "running" || !evidence.observation) return stale;
    fresh = evidence;
    return { ok: true, value: true };
  });
  const sample = async () => (await read(verify)).ok ? fresh : undefined;
  const before = await sample();
  if (!before) return;
  const pending = pendingDecisions(before.observation, before.world.questions);
  const check = await inspectCrew(ctx.expected, {
    rows: [row.worker], state: before.state, blocked: false, offers: [], reviews: [],
    observerSources: before.observerSources ?? [],
    pendingDecisions: pending,
  }, ports.observers);
  if (!isDeepStrictEqual(check.workers, [row])) return;
  const current = await sample();
  const record = current?.observation?.inputs.plans.record;
  if (!current || record?.kind !== "read" || !record.live || record.view.tip.kind !== "at") return;
  if (!isDeepStrictEqual(pending, pendingDecisions(current.observation, current.world.questions))
    || !isDeepStrictEqual(before.observerSources, current.observerSources)) return;
  return record.view.tip.sha;
}

interface Pending {
  handle: WorkerHandle;
  question: WorkerQuestion;
  tip: string;
  now: number;
  verify: VerifyLease;
}

async function resolve(pending: Pending, ctx: ManagedTickContext, ports: DecisionPorts): Promise<Action> {
  const { question, handle, now, tip, verify } = pending;
  const { spec, phase, id, task, preview } = question;
  const file = runReceipt(handle, id);
  const current = () => choiceFor(question, preview && ports.authority(preview.binding));
  const choice = structuredClone(current());
  const prior = readReceipt(file);
  const authorized = () => ports.writerCurrent(structuredClone(ctx.expected), tip) === true && verify().ok;
  if (!authorized()) return prior ? retire(file, prior) : reconcile;
  if (choice.kind === "council") return prior ? retire(file, prior) : { kind: "council" };
  let unchanged = () => readReceipt(file) === undefined;
  if (choice.kind !== "immediate") {
    const timed = choice.kind === "intervention";
    const stage = stageNotice(file, [handle, question, choice], {
      spec, phase, task, question: question.question,
      recommendation: timed ? choice.answer : "Review the original question in the registered session.",
      ...(timed && { windowMs: WINDOW_MS }),
    }, now);
    if (stage.kind !== "expired") return stage;
    unchanged = stage.current;
  } else if (prior) return retire(file, prior);
  if (!("answer" in choice) || !validTime(now)) return reconcile;
  const fence = () => {
    const time = ports.now();
    return authorized() && validTime(time) && time >= now && unchanged() && isDeepStrictEqual(current(), choice)
      ? { ok: true, value: true } as const : stale;
  };
  const { owner } = ctx.expected;
  const write = await writeRecord(ports.record, view => {
    if (view.tip.kind !== "at" || view.tip.sha !== tip || !fence().ok) return { refused: stale.reason };
    const edit = answerPlan({ spec, id, text: choice.answer, ifVersion: question.version,
      by: "overseer", at: new Date(now).toISOString() })(view);
    if (!("ops" in edit)) return edit;
    const [op] = edit.ops;
    if (op?.op !== "update" || !isPlainObject(op.patch.answer)) return { refused: stale.reason };
    op.patch.answer.actor = { ref: owner.session, host: owner.machine };
    return edit;
  }, { validate: validateRecordDoc, boardSession: { own: owner.session, sources: [owner.session.source], verifyLease: fence } });
  return write.kind === "landed" ? { kind: "decided" } : reconcile;
}

async function prepare(ctx: ManagedTickContext, ports: Ports, row: Held, lease: VerifyLease): Promise<Result<Action>> {
  const { repository } = ctx.expected;
  const common = gitCommonDir(gitAt(ctx.projectDir, ctx.runner));
  if (!common.ok || realpathSync(common.value) !== repository) return stale;
  const file = stateDirIn(repository, "crew", "reservations.json");
  const saved = readIfPresent(file);
  if (!saved || !reservationDocument(saved, repository)?.some(w => isDeepStrictEqual(w, row.worker))) return stale;
  const verify = () => readIfPresent(file) === saved ? lease() : stale;
  const tip = await refresh(ctx, ports, row, verify);
  if (!tip || !verify().ok) return stale;
  const { handle } = row.worker;
  const now = ports.decisions.now();
  if (row.kind === "attention" && (row.reason === "input" || row.reason === "approval")) {
    const { spec, id: phase } = handle.reservation.target;
    const file = runReceipt(handle, "native-" + handle.reservation.launchKey + "-" + row.reason);
    const stage = stageNotice(file, handle, { spec, phase, session: handle.session,
      question: "Worker waiting for " + row.reason, recommendation: "Open the verified session and check the live request." }, now);
    return { ok: true, value: stage.kind === "expired" ? reconcile : stage };
  }
  if (!row.question) return stale;
  return { ok: true, value: await resolve({ handle, question: row.question, tip, now, verify }, ctx, ports.decisions) };
}

export async function handleDecisions(ctx: ManagedTickContext, ports: Ports, check: CrewCheck) {
  const reports: Promise<DecisionReport>[] = [];
  if (check.state !== "running") return [];
  for (const row of check.workers) {
    if (row.kind === "reconcile" || row.worker.state !== "owned") continue;
    const native = row.kind === "attention" && (row.reason === "input" || row.reason === "approval");
    if (!native && !row.question) continue;
    const { spec, id: phase } = row.worker.handle.reservation.target;
    const scope = { spec, phase, id: native ? "native" : row.question!.id };
    try {
      const result = await withWorkspaceLease(ctx.projectDir, ctx.runner, verify => prepare(ctx, ports, row, verify));
      const action = result.ok ? result.value : reconcile;
      // Start delivery outside the lease. Other workers can decide while the receipt is pending.
      const report = "file" in action ? deliver(action, ports.decisions).catch(() => reconcile) : Promise.resolve(action);
      reports.push(report.then(value => ({ ...scope, ...value })));
    } catch { reports.push(Promise.resolve({ ...scope, ...reconcile })); }
  }
  return Promise.all(reports);
}
