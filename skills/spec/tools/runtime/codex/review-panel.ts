import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import type { ManagedReviewBinding } from "./managed-review-binding";
import { sameSource } from "../identity";
import type { SessionRef } from "../sessions";
import { matchesPersonaPath } from "./personas";
import type { Delivery } from "./review-delivery";
import { reviewerKey } from "./review-evidence";
import { reviewPrompts, SelectionError, type ReviewContext } from "./review-panel-prompts";
import { independentReview, reviewerPrompt, verifyReviewerReceipts, type ReviewerSeat, type ReviewPanel, type SpecialistOutcome } from "./reviewer-receipts";
import { readPanel, type ReviewerReads } from "./reviewer-receipts-native";

type Scope = Omit<ReviewPanel, "seats">;
type Stage = "council" | "specialists";
type Request = { task_name: string; fork_turns: "none"; message: string };
type Reply = { status: "missing" } | ({ session: SessionRef; turn: string } & (
  { status: "reported"; text: string; delivery?: Delivery } | { status: "empty" | "failed" | "idle" | "timeout" }
));
type Job = { role: string; instructions: string; seat?: ReviewerSeat; lens?: string };
type Evidence = {
  stage: Stage;
  role: string;
  lens?: string;
  path?: string;
  id?: string;
  turn?: string;
  status: Reply["status"] | "uncertain" | "unavailable";
};
type Batch = { stage: Stage; slots: number | null; requested: string[] };
type Coverage = { seats: Evidence[]; batches: Batch[] };
type Reports = Coverage & { reports: { role: string; text: string }[] };
type Run = Result<SpecialistOutcome[]> & Coverage;

export interface ReviewPanelPorts {
  reads: ReviewerReads;
  projectCouncil?: readonly string[];
  capacity(stage: Stage): Promise<number | null>;
  delegate(request: Request): Promise<Reply>;
  verifyCouncilAndApply(reports: Reports): Promise<Result<ReviewContext>>;
  synthesize(reports: Reports): Promise<Result<{ path: string; text: string }>>;
}

function valid(id?: string) {
  return !!id && terminalWord(id) && id.trim() === id && id !== "-";
}

function accept(job: Job, reply: Reply, evidence: Evidence, used: Set<string>, reports: Reports["reports"]) {
  if (reply.status === "missing") {
    evidence.status = "missing";
    return;
  }
  const { session, turn, status } = reply;
  if (!sameSource(session.source, LOCAL_CODEX) || !valid(session.id) || !valid(turn) || used.has(reviewerKey(session.id))) return;
  used.add(reviewerKey(session.id));
  evidence.id = session.id;
  evidence.turn = turn;
  if (status === "reported") {
    if (!reply.text.trim()) return;
    reports.push({ role: job.role, text: reply.text });
  } else if (!["empty", "failed", "idle", "timeout"].includes(status)) return;
  evidence.status = status;
  if (job.seat) job.seat.delegate = { session, turn, instructions: job.instructions,
    ...(reply.status === "reported" && reply.delivery && { delivery: reply.delivery }), ...(status === "timeout" && { timedOut: true }) };
}

export async function runReviewPanel(input: Scope, ports: ReviewPanelPorts,
  onComplete?: (panel: ReviewPanel) => void, binding?: ManagedReviewBinding): Promise<Run> {
  const seats: Evidence[] = [];
  const batches: Batch[] = [];
  const reports: Reports["reports"] = [];
  const stop = (reason: string): Run => ({ ok: false, reason, seats, batches });
  const snapshot = () => structuredClone({ reports, seats, batches });
  try {
    const scope = structuredClone(input);
    const { pickup, author, owner } = scope;
    if (!independentReview(scope, binding)) return stop("Independent review entry required.");
    const used = new Set([author.id, pickup.outgoing, owner.id, ...(pickup.idleChildren ?? [])].map(reviewerKey));
    const prompts = reviewPrompts(pickup, ports.projectCouncil);
    async function current(jobs: Job[]) {
      await readPanel(ports.reads, { ...scope, seats: [] }, () => { throw Error("Unexpected delegate"); });
      return isDeepStrictEqual(scope, input) && jobs.every(({ seat }) =>
        !seat || matchesPersonaPath(pickup.cwd, pickup.root, seat.role, seat.path));
    }

    async function group(stage: Stage, jobs: Job[]) {
      const rows: Evidence[] = jobs.map(({ role, seat, lens }) => ({ stage, role, lens, path: seat?.path, status: "unavailable" }));
      seats.push(...rows);
      let start = 0;
      while (start < jobs.length) {
        const slots = await ports.capacity(stage).catch(() => null);
        if (slots === null || !Number.isSafeInteger(slots) || slots <= 0) {
          batches.push({ stage, slots: slots === 0 ? 0 : null, requested: [] });
          return "No verified delegate capacity. Preserve the remaining lenses.";
        }
        const batch = jobs.slice(start, start + slots);
        if (!await current(jobs)) return "Review selection changed.";
        batches.push({ stage, slots, requested: batch.map((job) => job.role) });
        const outcomes = await Promise.allSettled(batch.map(async ({ role, instructions, seat }) => {
          const message = seat ? reviewerPrompt(pickup, seat, instructions) : instructions;
          return structuredClone(await ports.delegate({ task_name: role.replaceAll("-", "_"), fork_turns: "none", message }));
        }));
        for (const [offset, result] of outcomes.entries()) {
          const row = rows[start + offset]!;
          row.status = "uncertain";
          if (result.status === "fulfilled") accept(batch[offset]!, result.value, row, used, reports);
        }
        if (rows.some((row) => row.status === "uncertain")) return "Ambiguous delegate evidence. Reconcile before retrying.";
        start += batch.length;
      }
      if (!await current(jobs)) return "Review selection changed during delegation.";
    }

    const council = await group("council", prompts.council);
    if (council) return stop(council);
    if (!reports.length) return stop("No council reports. Review remains pending.");
    const context = await ports.verifyCouncilAndApply(snapshot());
    if (!context.ok) return stop(context.reason);
    const jobs = prompts.specialists(context.value).map(({ seat, instructions }) => ({ role: seat.role, instructions, seat }));
    const specialists = await group("specialists", jobs);
    if (specialists) return stop(specialists);
    const record = await ports.synthesize(snapshot());
    if (!record.ok) return stop(record.reason);
    const panel = { ...scope, seats: jobs.map(({ seat }) => seat) };
    const checked = await verifyReviewerReceipts(ports.reads, panel, record.value, binding);
    if (!checked.ok) return stop(checked.reason);
    if (!isDeepStrictEqual(scope, input) || checked.value.some((outcome) =>
      seats.find((row) => row.role === outcome.role)?.status !== ("gap" in outcome ? outcome.gap : "reported")))
      return stop("Review evidence changed. Preserve the record and verify participation.");
    if (seats.every(row => row.status === "reported")) onComplete?.(structuredClone(panel));
    return { ...checked, seats, batches };
  } catch (error) {
    if (error instanceof SelectionError) return stop(error.message);
    return stop("Cannot verify review assignments. Preserve evidence and reconcile before retrying.");
  }
}
