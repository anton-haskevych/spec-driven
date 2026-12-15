import { realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { FILES_ONLY, type PlanSource } from "../plan/read-plans";
import { inspectCandidate } from "../runtime/codex/candidate";
import { receiveManagedReview, type ConfirmedReviewer, type ManagedReviewResultAuthority, type ReviewResultScope } from "../runtime/codex/managed-review-result";
import { composeManagedReview } from "../runtime/codex/managed-review-compose";
import { brief } from "../runtime/codex/pickup-native";
import type { Pickup } from "../runtime/codex/pickup-state";
import { reviewPrompts } from "../runtime/codex/review-panel-prompts";
import { reviewerPrompt } from "../runtime/codex/reviewer-receipts";
import { sessionKey } from "../runtime/identity";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { holder } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import { message, panelForPickup } from "./codex-reviewer-receipts-fixture";
import type { AssignmentFixture, runAssignmentCommands } from "./managed-review-assignment-fixture";
import type { reviewSocket } from "./managed-review-socket-fixture";
import type { ReviewTrial } from "./managed-review-controller";
import { commandHistory } from "./managed-review-command-fixture";
import { runtimeSession } from "./runtime-claim-factories";

const ok = <T>(value: T) => ({ ok: true, value } as const);
const spec = "checkout";
const packageRoot = realpathSync(join(import.meta.dir, "../../../.."));

export async function resultFixture(dir: string, runner: Runner, head: string,
  options: { root?: string; plans?: PlanSource; commands?: boolean; deliver?: typeof runAssignmentCommands;
    socket?: ReturnType<typeof reviewSocket>; invite?: (approval: ConfirmedReviewer["invitation"], observe: () => SessionSnapshot) => Promise<ReviewTrial> } = {}) {
  const { plans = FILES_ONLY, invite, root = packageRoot } = options;
  const joined = plans.joined(spec);
  const tip = plans.record.kind === "read" ? plans.record.view.tip : undefined;
  const author = { source: CLAUDE_CODE_SOURCE, id: crypto.randomUUID() };
  const cwd = realpathSync(dir);
  const common = join(cwd, ".git");
  const assets = inspectCandidate(root);
  const origin = claimOriginKey(gitAt(cwd, runner));
  if (!assets.ok || !origin.ok || !origin.value) throw Error("fixture setup");
  const installation = { ...assets.value, id: "spec-driven@fixture", enabled: true } as const;
  const current = { author, generation: "first", holder, cwd, common, originKey: origin.value };
  const approval: ConfirmedReviewer["invitation"] = {
    scope: { action: "invite-review", shared: true, reviewer: { source: LOCAL_CODEX, kind: "fresh-root", installation },
      publication: { ...current, spec, head, main: head, branch: "main", defaultBranch: "main", recordHead: tip?.kind === "at" ? tip.sha : null,
        plan: joined ? { kind: "joined", version: joined.spec.planVersion } : { kind: "files" } } },
    publicationTurn: "publish-plan", reviewTurn: "invite", approved: true, unanswered: false,
  };
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(author, { cwd, status: "busy" })],
    coverage: [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({ source, state: "complete" })),
  };
  const recipient = { current, snapshot, plans };
  const sent = await invite?.(approval, () => recipient.snapshot);
  const invitation = sent?.invitation ?? approval;
  const reviewer = { source: LOCAL_CODEX, id: sent ? crypto.randomUUID() : "owner" };
  const firstTurn = sent ? crypto.randomUUID() : "review";
  const confirmation: ConfirmedReviewer = structuredClone({ invitation, firstTurn, reviewer });
  const base: Pickup = { schema: 2, mode: "review", spec, cwd, original: cwd, head, root, revision: installation.revision, outgoing: sessionKey(author) };
  const input = sent?.input ?? [{ type: "text", text: brief(base) }];
  const pickup = { ...base, successor: reviewer.id, orientation: firstTurn, reviewTurn: firstTurn };
  const f = panelForPickup(pickup, input, true);
  const receiver = f.threads.get(reviewer.id)!.thread;
  const idle = receiver.status;
  f.record.text = f.record.text.replace("Partial coverage.", "All five specialists reported.");
  const context = { phaseTable: "1 Total", graph: spec, ledgerPaths: [], playbooks: "", lessons: "" };
  const prompts = reviewPrompts(pickup);
  const jobs = prompts.specialists(context);
  const council = new Map(prompts.council.map(job => [job.role, job.instructions]));
  const assignments = new Map(prompts.council.map(job => [job.role, job.role]));
  for (const [id, text] of council) {
    const child = nativeThread(id, cwd, reviewer.id);
    child.thread.forkedFromId = null;
    f.threads.set(id, child);
    f.statuses.set(id, "completed");
    f.rows.set(id, [
      { type: "userMessage", id: "start", content: [{ type: "text", text }] }, message("Private advice. " + id),
    ].map(item => ({ turnId: "turn-" + id, item })));
  }
  for (const [i, { seat, instructions }] of jobs.entries()) {
    const id = f.seats[i]!.delegate!.session.id;
    assignments.set(seat.role, id);
    f.rows.get(id)![0]!.item.content = [{ type: "text", text: reviewerPrompt(pickup, seat, instructions) }];
  }

  recipient.snapshot = { ...snapshot, sessions: [...snapshot.sessions, runtimeSession(reviewer, { cwd })] };
  const inputs: Parameters<typeof composeManagedReview>[1] = {
    runner, invitation: { read: async () => ok(invitation) }, confirmed: async () => ok(confirmation),
    recipient: async () => ok(recipient),
    reads: { source: LOCAL_CODEX, async request(method, params) {
      const id = String(params.threadId);
      if (id.startsWith("council-") && !council.has(id)) throw Error("Missing council seat");
      if (method === "thread/read" && params.includeTurns) {
        const rows = f.rows.get(id)!;
        const turn = { id: rows[0]!.turnId, status: f.statuses.get(id), items: rows.map(row => row.item) };
        return ok(structuredClone({ thread: { ...f.threads.get(id)!.thread, turns: [turn] } }));
      }
      if (method === "thread/items/list" && options.commands && params.limit !== 1) {
        f.calls.push(method + " " + id);
        return ok({ data: structuredClone(f.rows.get(id)!), nextCursor: null });
      }
      return f.reads.request(method, params);
    } },
  };
  const source = inputs.reads;
  const socket = options.socket;
  let review: AssignmentFixture["review"];
  if (sent) {
    if (!socket) throw Error("Missing isolated review socket");
    const active = { type: "active", activeFlags: [] };
    receiver.status = active;
    f.statuses.set(reviewer.id, "inProgress");
    socket.watch(confirmation, source);
    const ack = { threadId: reviewer.id, turnId: firstTurn };
    const trial = await sent.select(ack);
    socket.retain(trial.close);
    Object.assign(inputs, trial.bound);
    review = trial.review;
    if (!options.deliver) {
      receiver.status = idle;
      f.statuses.set(reviewer.id, "completed");
    }
  }
  if (options.commands) await commandHistory(f, assignments, inputs, context);
  const pending = await options.deliver?.({ ...f, inputs: { ...inputs, reads: source }, assignments, recipient, context, review,
    confirmation, useReads: socket?.use }, f.record, () => {
    socket?.use(source);
    receiver.status = idle;
    f.statuses.set(reviewer.id, "completed");
  });
  const ports: Parameters<typeof composeManagedReview>[2] = {
    async capacity(stage) { return stage === "council" ? 4 : 5; },
    async assignment(task) {
      const id = assignments.get(task.task_name.replaceAll("_", "-"));
      return id ? { id } : null;
    },
    async verifyCouncilAndApply() { return ok(context); },
    async synthesize() { return ok(f.record); },
  };
  const compose = () => composeManagedReview(spec, inputs, ports);
  const composed = pending ? ok(pending.receipt) : await compose();
  if (!composed.ok) throw Error(composed.reason);
  const panel = composed.value;
  const scope: ReviewResultScope = { action: "publish-review", confirmation: structuredClone(panel.confirmation),
    destination: "refs/heads/main", reviewedAt: "b".repeat(40), publishedAt: "b".repeat(40), artifact: structuredClone(panel.draft) };
  const publication = { scope, turn: "publish-findings", approved: true, unanswered: false } as const;
  f.calls.length = 0;
  const authority: ManagedReviewResultAuthority = {
    ...inputs, panel: async () => ok(panel), publication: async () => ok(publication),
  };
  const receive = () => receiveManagedReview(spec, authority);
  return { ...f, pending, context, panel, compose, ports, inputs, assignments, authority, receive, invitation, confirmation, publication, scope, recipient, council };
}
