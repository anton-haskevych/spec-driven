import { corrections, verifyChanges } from "./review-corrections";
import { expect } from "bun:test";
import type { runAuthorReviewCycle, CycleStep } from "../runtime/codex/author-review-cycle";
import type { ResumeReview } from "../runtime/codex/author-review-assignments";
import { pendingPickup, pickupFile } from "../runtime/codex/pickup-state";
import { committedReview } from "../runtime/codex/review-commit";
import type { cycleHost } from "./author-review-cycle-host";
import { assessment, message } from "./codex-reviewer-receipts-fixture";
import type { WorkingCopy } from "./git-repo";
import { dir, own, slug } from "./planning-fixture";
import { checkReviewOutput } from "./review-override";
import { checkInterrupted, checkOverrideDrift, readPriorArt, recoverUnloaded, type recordPriorArt } from "./review-override-cycle";

const fork = "integration-architect — Round half cents up or round half cents down?";
const answer = "Round half cents up";

type CycleResult = Awaited<ReturnType<typeof runAuthorReviewCycle>>;

export function requireKind<K extends CycleResult["kind"]>(result: CycleResult, kind: K): asserts result is CycleResult & { kind: K } {
  if (result.kind !== kind) throw Error("Expected " + kind + ", got " + ("reason" in result ? result.reason : result.kind));
}

export type ReviewStep = Extract<CycleStep, { action: "review" }>;
type Invoke = (step: ReviewStep) => Promise<CycleResult>;
interface ReviewDriver {
  clear?: boolean;
  recordPriorArt?: typeof recordPriorArt;
  reviewer: Invoke;
  author: Invoke;
  afterThree(step: ReviewStep): Promise<void>;
  beforeCommit?(step: ReviewStep): Promise<void>;
}

async function checkCouncil(pilot: WorkingCopy, f: ReturnType<typeof cycleHost>, driver: ReviewDriver) {
  const { reviewer, author, afterThree } = driver;
  const { cwd, runner } = f.host;
  const file = pickupFile(cwd, runner);
  const head = () => pilot.git("rev-parse", "HEAD");
  const base = head();
  const attempted: NonNullable<ResumeReview["attempted"]> = {};
  const review = { action: "review", spec: slug, slots: [3], attempted } satisfies CycleStep;
  const run = (changes: Partial<ResumeReview> = {}) => reviewer({ ...review, ...changes });
  const wrong = await author(review);
  requireKind(wrong, "blocked");
  expect(wrong.reason).toContain("[reviewer-identity]");
  const first = await run();
  requireKind(first, "delegate");
  expect(first.orientation).toContain("First open phase: phases/phase-1-price.md");
  expect(first.orientation).toContain("Initiating: codex/configured-local-daemon/" + f.reviewer.env.CODEX_THREAD_ID);
  expect(first.tasks).toHaveLength(3);
  const reservation = pendingPickup(file)!;
  expect(reservation).toMatchObject({ head: base, outgoing: own, orientation: "orientation" });
  const unchanged = () => {
    expect(pendingPickup(file)).toEqual(reservation);
    expect(head()).toBe(base);
    expect(pilot.git("status", "--porcelain")).toBe("");
  };
  for (const task of first.tasks) {
    if (!f.executions.has(task.task_name)) f.turns.get(f.reviewer.env.CODEX_THREAD_ID)![0]!.items.push({
      id: "spawn-" + task.task_name, type: "collabAgentToolCall", tool: "spawnAgent", status: "completed",
    });
    f.report(task, "Both discounts are in scope. Keep the announcement gated.");
    attempted[task.task_name] = "sent";
  }
  review.slots.push(3);
  const partialReplay = await run({ attempted: { council_1: "sent" } });
  requireKind(partialReplay, "blocked");
  expect(partialReplay.reason).toContain("[assignment-replay]");
  expect(partialReplay.reason).toContain("attempted");
  expect(partialReplay.reason).not.toContain(cwd);
  await afterThree(review);
  unchanged();
  const fourth = await run();
  requireKind(fourth, "delegate");
  expect(fourth.tasks.map(t => t.task_name)).toEqual(["council_4"]);
  expect(fourth.reports).toHaveLength(3);
  f.report(fourth.tasks[0]!, "Check how both rules handle a zero total.");
  attempted.council_4 = "sent";
  expect((await run()).kind).toBe("verify-council");
  return { f, run, review, unchanged, reservation, base, file, head, pilot, driver };
}

type Council = Awaited<ReturnType<typeof checkCouncil>>;

async function checkSpecialists({ f, review, run, reservation, driver }: Council) {
  const { attempted } = review;
  const council = { questions: [], context: {
    graph: slug, phaseTable: "1 Discounts, 2 Announce", ledgerPaths: [dir + "/ledger/INDEX.md"],
    playbooks: "Cart pricing", lessons: "Preserve zero totals",
  } };
  const next = (synthesis?: ResumeReview["synthesis"]) => run({ council, synthesis });
  for (let i = 0; i < 2; i++) {
    review.slots.push(2);
    const batch = await next();
    requireKind(batch, "delegate");
    expect(batch.tasks).toHaveLength(2);
    for (const task of batch.tasks) {
      expect(task.message).toContain(council.context.playbooks);
      const integration = task.task_name === "integration_architect";
      if (integration) expect(task.message).toContain(".claude/agents/integration-architect.md");
      f.report(task, integration && !driver.clear ? assessment("rethink").replace("No findings.", fork) : assessment("sound"));
      attempted[task.task_name] = "sent";
    }
  }
  review.slots.push(1);
  const last = await next();
  requireKind(last, "delegate");
  expect(last.tasks.map(t => t.task_name)).toEqual(["prior_art_reviewer"]);
  const missing = last.tasks[0]!;
  expect(missing.message).toContain(council.context.lessons);
  expect(() => readPriorArt({ ...reservation, head: "0".repeat(40) }, missing)).toThrow("Wrong specialist assignment");
  const { path: persona, marker } = readPriorArt(reservation, missing);
  driver.recordPriorArt?.(f, reservation, missing, council.context);
  expect(f.executions.has(missing.task_name)).toBeTrue();
  attempted[missing.task_name] = "sent";
  return { council, next, missing, marker, persona };
}

type Specialists = Awaited<ReturnType<typeof checkSpecialists>>;

async function checkMissing({ f, unchanged, reservation }: Council, { next, missing, persona }: Specialists) {
  const partial = await next({ questions: [fork] });
  requireKind(partial, "blocked");
  expect(partial.reason).toContain("prior-art-reviewer (missing)");
  if (!("reports" in partial)) throw Error("Lost partial evidence");
  expect(checkReviewOutput(reservation.cwd, reservation.root, partial, "missing")).toBeTrue();
  expect(partial.reports).toHaveLength(8);
  expect(partial.seats.at(-1)).toMatchObject({ role: "prior-art-reviewer", path: persona, status: "missing" });
  expect(partial.seats.at(-1)).not.toHaveProperty("id");
  unchanged();

  const priorArt = f.report(missing, undefined);
  const silent = await next({ questions: [fork] });
  requireKind(silent, "blocked");
  expect(silent.reason).toContain("prior-art-reviewer (idle)");
  if (!("reports" in silent)) throw Error("Lost partial evidence");
  expect(silent.reports).toEqual(partial.reports);
  expect(silent.seats.at(-1)).toMatchObject({ role: "prior-art-reviewer", path: persona, status: "idle",
    id: "child-prior_art_reviewer", turn: "turn-child-prior_art_reviewer" });
  unchanged();
  await checkInterrupted(f, next);
  unchanged();
  return { ...priorArt, retained: partial.reports };
}

type PriorArt = Awaited<ReturnType<typeof checkMissing>>;

async function checkLateReport(
  { f, unchanged, run, review, reservation, pilot, driver }: Council, { marker, missing, next, council }: Specialists, priorArt: PriorArt,
) {
  const items = f.turns.get("child-" + missing.task_name)![0]!.items;
  items.push(message(assessment("sound").replace("Checked.", marker + " Percentage uses the original subtotal.")));
  const assignment = items[1]!;
  const exact = assignment.aggregatedOutput;
  assignment.aggregatedOutput = String(exact).slice(0, -1);
  const refusal = "[assignment-delivery]";
  expect(await next()).toMatchObject({ kind: "blocked", reason: expect.stringContaining(refusal) });
  unchanged();
  assignment.aggregatedOutput = exact;
  const changed = { ...council, context: { ...council.context, lessons: "different" } };
  expect(await run({ council: changed })).toMatchObject({ kind: "blocked", reason: expect.stringContaining(refusal) });
  const supplied = { ...review, council, assignments: { prior_art_reviewer: { id: own } } };
  expect((await driver.reviewer(supplied)).kind).toBe("blocked");
  priorArt.evict();
  const ready = await recoverUnloaded(f, next, priorArt.retained);
  requireKind(ready, "synthesize");
  expect(checkReviewOutput(reservation.cwd, reservation.root, ready, "reported")).toBeTrue();
  expect(checkReviewOutput(reservation.cwd, reservation.root, ready, "missing")).toBeFalse();
  await checkOverrideDrift(pilot, reservation, next, unchanged);
  expect(ready.reports).toHaveLength(9);
  expect(ready.batches.map(b => b.slots)).toEqual(review.slots);
  expect(ready.batches.map(b => b.requested.length)).toEqual([3, 1, 2, 2, 1]);
}

async function checkDecision({ f, unchanged, driver: { clear } }: Council, { next }: Specialists) {
  const questions = clear ? [] : [fork];
  if (!clear) {
    expect((await next({ questions: [] })).kind).toBe("blocked");
    const decision = await next({ questions });
    requireKind(decision, "decision");
    expect(decision.question).toContain(fork);
    expect(decision.question).not.toMatch(/Review check|answered \|/);
    unchanged();
    f.decide(decision.question, answer);
  }
  const answered = await next({ questions });
  requireKind(answered, "synthesize");
  expect(answered.rows).toEqual(clear ? [] : ["answered | " + fork + " | " + answer]);
  const specialists = answered.seats.filter(s => s.stage === "specialists");
  const path = "reviews/2026-12-12-discount-base.md";
  const text = [
    "---", "date: 2026-12-12", "slug: discount-base", "spec-phase-at-review: 1 Discounts",
    "agents: [" + specialists.map(s => s.role).join(", ") + "]", "---", "# Discount base", "", "## Summary",
    "Four council reports. Five specialists in batches of two, two and one. Prior art arrived late.", "",
    ...specialists.map(s => ["- Specialist", s.role, s.id, !clear && s.role === "integration-architect" ? "rethink" : "sound", s.path].join(" | ")),
    "", "## Forks put to the user", "- " + (answered.rows[0] ?? "none"), "", "## Resolved by the synthesizer", "None.",
    "", "## Findings", clear ? "Clarify the zero total test." : "Apply the rounding decision to totals.",
    "", "## Rejected or unverified", "None.", "",
  ].join("\n");
  return { path, text, questions };
}

async function checkCommit(state: Council, specialists: Specialists, priorArt: PriorArt, beforeCommit?: ReviewDriver["beforeCommit"]) {
  const { pilot, f, unchanged, review, base, head, file, reservation } = state;
  const { runner } = f.host;
  const { next, council } = specialists;
  const { path, text, questions } = await checkDecision(state, specialists);
  const edits = corrections(pilot, questions.length ? answer : undefined);
  const draft = { path, text, edits };
  const commit = (text: string) => next({ questions, commit: { ...draft, text } });
  priorArt.unload();
  expect(await commit(text)).toMatchObject({ ok: false, kind: "blocked", reason: expect.stringContaining("prior-art-reviewer (missing)") });
  unchanged();
  priorArt.reload();
  f.plugin.enabled = false;
  expect((await commit(text)).kind).toBe("blocked");
  f.plugin.enabled = true;
  if (questions.length) expect((await next({ questions: [], commit: draft })).kind).toBe("blocked");
  if (questions.length) expect((await commit(text.replace(answer, "Use the discounted price"))).kind).toBe("blocked");
  expect((await commit(text.replace("child-prior_art_reviewer", own))).kind).toBe("blocked");
  unchanged();
  if (reservation.publishedPlan && questions.length) {
    const unsafe = { path: "ledger/principle-subtotal.md", text: "Replace the existing ledger." };
    expect((await next({ questions, commit: { ...draft, edits: [...edits.slice(0, 2), unsafe, ...edits.slice(2)] } })).kind).toBe("blocked");
    unchanged();
  }
  if (beforeCommit) {
    await beforeCommit({ ...review, council, synthesis: { questions, commit: draft } });
    unchanged();
  }
  const done = await commit(text);
  requireKind(done, "committed");
  expect(done.ok).toBeTrue();
  expect(done.value).toBe(head());
  expect(committedReview(reservation, runner, done.value, "applied")).toEqual({ ok: true, value: draft });
  verifyChanges(pilot, base, draft);
  expect(pendingPickup(file)).toBeUndefined();
  expect((await commit(text)).kind).toBe("blocked");
}

export async function reviewCases(pilot: WorkingCopy, f: ReturnType<typeof cycleHost>, driver: ReviewDriver) {
  const state = await checkCouncil(pilot, f, driver);
  const specialists = await checkSpecialists(state);
  const priorArt = await checkMissing(state, specialists);
  await checkLateReport(state, specialists, priorArt);
  await checkCommit(state, specialists, priorArt, driver.beforeCommit);
}
