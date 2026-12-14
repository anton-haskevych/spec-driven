import { afterAll, beforeAll, expect, test } from "bun:test";
import { planningRefusal } from "../runtime/planning";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { pendingPickup, pickupFile } from "../runtime/codex/pickup-state";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { paymentReview } from "./codex-review-fixture";
import { checkReviewEntry } from "./codex-review-entry-fixture";
import { changedInvitation, checkAuthorReview } from "./author-review-cases";
import { checkReviewBridge } from "./codex-review-bridge-fixture";
import { panelForPickup } from "./codex-reviewer-receipts-fixture";
import { withSettings } from "./tree";
import { pilotCommandRefusal, pilotModeRefusal, type LocalPilot } from "../runtime/workflow-capabilities";
import { run } from "../spec";
import { createContextFixture } from "./context-fixture";
import { phaseCommand } from "../commands/phase";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo } from "./joined-repo";

const pilot: LocalPilot = { kind: "local-pilot", mode: "execute", spec: "checkout", phase: "2" };

test("pilot refuses unready command families and unknown commands before dispatch", async () => {
  for (const name of ["claim", "trees", "board", "list", "launch", "crew", "push", "publish-docs", "pr", "owner", "focus", "ship", "page", "__proto__", "new-command"]) {
    expect(pilotCommandRefusal([name, "take", "checkout", "2"], pilot)).toContain("unavailable in local-pilot");
    expect(await run([name], "/missing", { workflow: pilot })).toContain("unavailable in local-pilot");
  }
});

test("pilot refuses context inference, unsupported modes and another target before its override", async () => {
  const context = { run() { throw new Error("must not dispatch"); } };
  for (const args of [[], ["execute"], ["execute", "checkout"], ["execute", "checkout", "3"], ["review", "checkout", "2"], ["execute", "other", "2"]]) {
    expect(await run(["context", ...args], "/missing", { workflow: pilot, context })).toContain("local-pilot");
  }
  expect(await run(["context", "execute", "checkout", "phase", "2"], "/missing", {
    workflow: pilot, context: { run: () => "configured native context" },
  })).toBe("configured native context");
});

test("pilot enables local validation and exact progress actions without outward sub-actions", () => {
  for (const argv of [
    ["doctor", "checkout"], ["graph", "checkout"], ["ready", "checkout"], ["playbooks", "checkout"],
    ["gates", "--name", "local"], ["settings"], ["lessons", "recall", "src/file.ts"],
    ["lessons", "add", "gotcha.md", "checkout"], ["phase", "tick", "checkout", "2", "#1"],
    ["phase", "park", "checkout", "2", "question"], ["phase", "unpark", "checkout", "2", "answer"],
  ]) expect(pilotCommandRefusal(argv, pilot)).toBeUndefined();
  for (const argv of [["phase", "deployed", "checkout", "2", "--land"], ["phase", "add", "checkout"], ["phase", "tick", "checkout", "3", "#1"], ["lessons", "new-action"], ["lessons", "add", "--summary", "checkout", "x.md", "other"]]) {
    expect(pilotCommandRefusal(argv, pilot)).toContain("local-pilot");
  }
});

test("pilot mode contract is explicit and Claude dispatch keeps its default behavior", async () => {
  for (const mode of ["execute", "resume", "handoff", "update", "status", "prep", "create", "idea", "review"]) expect(pilotModeRefusal(mode)).toBeUndefined();
  for (const mode of ["babysit", "oversee-crew"]) expect(pilotModeRefusal(mode)).toContain("local-pilot");
  expect(await run(["context", "anything"], "/missing", { context: { run: () => "legacy override" } })).toBe("legacy override");
  expect(await run(["settings"], "/missing")).toContain("plugin defaults");
  expect(await run(["unknown"], "/missing")).toStartWith("usage:");
  expect(await run(["context", "execute", "checkout", "2"], "/missing", { workflow: pilot }))
    .toContain("context binding unavailable in local-pilot");
});

test("raw spec executable refuses Codex before invoking legacy commands", () => {
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../spec.ts`, "claim", "take", "checkout", "2"], {
    cwd: import.meta.dir, env: { ...process.env, CODEX_THREAD_ID: "fixture-thread", CLAUDE_CODE_SESSION_ID: "" },
  });
  expect(child.exitCode).toBe(1);
  expect(child.stdout.toString()).toContain("Codex requires the packaged native entry");
  expect(child.stdout.toString()).not.toContain("claim:");
});

test("park advice follows declared workflow while Claude keeps its push instruction", async () => {
  const fixture = createContextFixture();
  try {
    const args = ["phase", "park", "checkout", "2", "Which option?"];
    expect(await run(args, fixture.project)).toContain("Commit and push the note, then hand off.");
    await run(["phase", "unpark", "checkout", "2", "Local"], fixture.project);
    const result = await run(args, fixture.project, { workflow: pilot });
    expect(result).toContain("Commit the note locally, then hand off.");
    expect(result).not.toContain("push the note");
  } finally { fixture.cleanup(); }
});

test("pilot: tick, park and unpark refuse on a joined spec and write nothing", async () => {
  const repo = joinedRepo("spec-pilot-joined-");
  try {
    const alpha: LocalPilot = { kind: "local-pilot", mode: "execute", spec: "alpha", phase: "2" };
    const deps = { runner: isolatedRunner, env: {}, now: () => new Date("2026-11-12T10:00:00Z") };
    for (const argv of [["tick", "alpha", "2", "2.3"], ["park", "alpha", "2", "question"], ["unpark", "alpha", "2", "answer"]]) {
      expect(pilotCommandRefusal(["phase", ...argv], alpha)).toBeUndefined();
      expect(await phaseCommand(repo.dir, argv, alpha, deps)).toBe(`phase ${argv[0]}: alpha is on the board; a Codex pilot can't write it yet`);
    }
    expect(repo.git("status", "--porcelain")).toBe("");
  } finally {
    repo.cleanup();
  }
});

const root = realpathSync(join(import.meta.dir, "../../../.."));
const dir = "docs/specs/checkout";
const oldReview = dir + "/reviews/2026-12-01-initial.md";
const newReview = dir + "/reviews/2026-12-11-payment-boundary.md";
const badReviews = ["outside", "overwrite", "missing", "empty", "progress", "task", "research", "unanswered", "false-credit", "override", "invisible"];
let repo: TestRepo;
let reviewCopy: WorkingCopy;
let deps: CodexEntryDeps;
let outgoing: CodexEntryRequest;
let incoming: CodexEntryRequest;
let threads: Record<string, ReturnType<typeof nativeThread>>;
let calls: string[];
let brief: unknown;
let loseTurn: boolean;
let firstStatus: string;

const firstMessage = () => ({ id: "first-message", type: "userMessage", content: brief });
const request: ProbeRpc["request"] = async (method, params) => {
  calls.push(method);
  const cwd = outgoing.cwd;
  switch (method) {
    case "thread/start":
      expect(params).toEqual({ cwd });
      threads.next = nativeThread("next", cwd);
      return { ok: true, value: { cwd, ...threads.next } };
    case "turn/start":
      expect(params.threadId).toBe("next");
      brief = params.input;
      if (loseTurn) return { ok: false, reason: "lost" };
      return { ok: true, value: { turn: { id: "first", status: "inProgress" } } };
    case "thread/read":
      if (params.includeTurns && loseTurn && params.threadId === "next") return { ok: true, value: { thread: {
        ...threads.next!.thread, status: { type: "active", activeFlags: [] },
        turns: [{ id: "first", status: firstStatus, items: [firstMessage()] }],
      } } };
      return { ok: true, value: threads[String(params.threadId)] };
    case "thread/turns/list": return { ok: true, value: { data: [{ id: "first", status: firstStatus }], nextCursor: null } };
    case "thread/items/list": return { ok: true, value: { data: [{ turnId: "first", item: firstMessage() }] } };
    default: throw Error("unexpected RPC: " + method);
  }
};

const checkouts = new Map<string, WorkingCopy>();
beforeAll(() => {
  repo = repoWithOrigin("pilot-review-");
  for (const name of ["scoped", "busy", "lost", "review-entry", ...badReviews]) checkouts.set(name, repo.clone(name));
});
afterAll(() => repo.cleanup());

test("approved local creation hands off once to a fresh independent reviewer",
  () => checkAuthorReview(repo, repo.clone("author-review"), isolatedRunner), 120_000);
test.each(["withdrawal", "replacement"] as const)("review invitation %s after root creation prevents a send",
  change => changedInvitation(repo, repo.clone("review-" + change), isolatedRunner, change), 60_000);
test("private review entry replays native decisions and scoped local evidence",
  () => checkReviewEntry(repo, checkouts.get("review-entry")!, isolatedRunner), 120_000);
test("private review bridge binds complete native reports to one scoped commit", () => checkReviewBridge(repo, isolatedRunner), 60_000);
test("a lost native report after commit preserves the reservation", () => checkReviewBridge(repo, isolatedRunner, true), 60_000);

function setupReview(name: string) {
  reviewCopy = checkouts.get(name)!;
  reviewCopy.write(dir + "/CLAUDE.md", "---\nstatus: active\ncreated: a\nupdated: b\n---\n# Checkout\n");
  reviewCopy.write(dir + "/ledger/INDEX.md", "# Ledger Index (layout v1)\n");
  reviewCopy.write(dir + "/progress.md", "- [ ] Phase 1 — Total → `phases/phase-1-total.md`\n");
  reviewCopy.write(dir + "/phases/phase-1-total.md", "---\nneeds: []\n---\n## Deliverables\n- [ ] Compute total\n");
  reviewCopy.write(oldReview, "# Earlier findings\n");
  reviewCopy.write(".claude/agents/integration-architect.md", "Trace checkout totals.\n");
  reviewCopy.commitAll("local spec");
  const cwd = realpathSync(reviewCopy.dir);
  incoming = { cwd, legacyProjectDir: repo.dir, request: { mode: "review", name: "checkout" },
    revision: "candidate", skill: join(root, "skills/spec/SKILL.md") };
  outgoing = { ...incoming, continueAt: reviewCopy.git("rev-parse", "HEAD"), skill: join(root, "skills/spec-review/SKILL.md") };
  threads = { author: nativeThread("author", cwd) };
  calls = [];
  loseTurn = false;
  firstStatus = "inProgress";
  deps = { env: { CODEX_THREAD_ID: "author" }, runner: isolatedRunner, assets: { root, version: "fixture", revision: "candidate" },
    now: () => "2026-12-11T12:00:00Z", observe: fixtureObserver(threads, []),
    checkPlanning: planningRefusal, connectReview: async () => ({ ok: true, value: { close() {}, request } }) };
}

function review(change: Partial<CodexEntryRequest> = {}) {
  return runCodexEntry({ ...incoming, ...change }, { ...deps, env: { CODEX_THREAD_ID: "next" } });
}

async function enter() {
  const started = await runCodexEntry(outgoing, deps);
  if (!started.ok) throw Error(started.reason);
  const pack = await review();
  if (!pack.ok) throw Error(pack.reason);
  return pack.value;
}

test("a scoped commit alone or partial reports preserve the review reservation and origin", async () => {
  setupReview("scoped");
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const initial = refs();
  const pack = await enter();
  expect(JSON.stringify(brief)).toContain("review checkout");
  expect(JSON.stringify(brief)).not.toContain("resume checkout");
  expect(pack).toContain("Whole-spec council first");
  expect(pack).toContain(".claude/agents/integration-architect.md");
  expect(pack).toContain("First open phase: phases/phase-1-total.md");
  firstStatus = "completed";
  reviewCopy.write(dir + "/design.md", "# Agreed boundary\n");
  const checked = await review({ command: ["doctor", "checkout", "--file", "design.md"] });
  expect(checked).toMatchObject({ ok: true, value: expect.stringContaining("clean (1 file)") });
  reviewCopy.write(dir + "/phases/phase-1-total.md", "---\nneeds: []\n---\nClarify usage.\n## Deliverables\n- [ ] Compute total\n");
  reviewCopy.write(newReview, paymentReview());
  reviewCopy.commitAll("review");
  const reviewedAt = reviewCopy.git("rev-parse", "HEAD");
  expect((await review()).ok).toBe(false);
  for (const flag of ["skip-worktree", "assume-unchanged"]) {
    reviewCopy.git("update-index", "--" + flag, oldReview);
    reviewCopy.write(oldReview, "Replaced findings");
    expect(reviewCopy.git("status", "--porcelain")).toBe("");
    expect(await review({ reviewedAt })).toMatchObject({ ok: false, reason: expect.stringContaining("history") });
    expect(existsSync(pickupFile(reviewCopy.dir, isolatedRunner))).toBe(true);
    reviewCopy.git("update-index", "--no-" + flag, oldReview);
    reviewCopy.git("restore", "--worktree", "--", oldReview);
  }
  expect(await review({ reviewedAt })).toMatchObject({ ok: false, reason: expect.stringContaining("specialist evidence") });
  const pickup = pendingPickup(pickupFile(reviewCopy.dir, isolatedRunner))!;
  const evidence = panelForPickup(pickup, brief);
  deps.reviewEvidence = evidence.panel;
  deps.connectReview = async () => ({ ok: true, value: { close() {}, request: evidence.reads.request } });
  const result = await review({ reviewedAt });
  if (result.ok) throw Error("retired an incomplete review");
  expect(result.reason).toContain("prior-art-reviewer — gap (missing)");
  expect(evidence.calls).toContain("thread/items/list a");
  expect(pendingPickup(pickupFile(reviewCopy.dir, isolatedRunner))).toEqual(pickup);
  expect((await review()).ok).toBe(false);
  expect(reviewCopy.git("show", "HEAD:" + oldReview)).toBe("# Earlier findings");
  expect(reviewCopy.git("status", "--porcelain")).toBe("");
  expect(refs()).toBe(initial);
}, 20000);

test("author, busy checkout, dirty base and board settings never start a panel here", async () => {
  setupReview("busy");
  expect(await runCodexEntry(incoming, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("independent reviewer") });
  threads.other = nativeThread("other", outgoing.cwd);
  expect((await runCodexEntry(outgoing, deps)).ok).toBe(false);
  delete threads.other;
  reviewCopy.write("unrelated.txt", "pending");
  expect(await runCodexEntry(outgoing, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("clean") });
  withSettings(reviewCopy);
  expect(await runCodexEntry(outgoing, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  expect(calls).toEqual([]);
}, 15000);

test("lost acknowledgement reconciles once and a reserved reviewer cannot change the request or use a busy predecessor", async () => {
  setupReview("lost");
  loseTurn = true;
  expect((await runCodexEntry(outgoing, deps)).ok).toBe(false);
  expect(await runCodexEntry(outgoing, deps)).toMatchObject({ ok: true, value: expect.stringContaining("Existing local review") });
  expect((await runCodexEntry(incoming, deps)).ok).toBe(false);
  expect((await review({ command: ["doctor", "checkout"] })).ok).toBe(false);
  expect((await review({ request: { mode: "resume", name: "checkout", hint: "1" } })).ok).toBe(false);
  expect((await review({ request: { mode: "review", name: "other" } })).ok).toBe(false);
  expect((await review({ reviewedAt: outgoing.continueAt })).ok).toBe(false);
  const busy = { type: "active", activeFlags: [] };
  threads.author!.thread.status = busy;
  expect(await review()).toMatchObject({ ok: false, reason: expect.stringContaining("occupies") });
  delete threads.author;
  brief = [{ type: "text", text: "review another" }];
  expect(await review()).toMatchObject({ ok: false, reason: expect.stringContaining("original review request") });
  expect(calls.filter((method) => method.endsWith("/start"))).toEqual(["thread/start", "turn/start"]);
}, 15000);

test.each(badReviews)("a review commit with %s evidence cannot end the reservation", async (problem) => {
  setupReview(problem);
  await enter();
  if (problem === "outside") reviewCopy.write("src/changes.ts", "implementation");
  if (problem === "overwrite") {
    reviewCopy.write(oldReview, "replacement");
    expect(await review()).toMatchObject({ ok: false, reason: expect.stringContaining("history") });
  }
  if (problem === "progress") reviewCopy.write(dir + "/progress.md", "- [x] Phase 1 — Total → `phases/phase-1-total.md`\n");
  if (problem === "task") reviewCopy.write(dir + "/phases/phase-1-total.md", "---\nneeds: []\n---\n## Deliverables\n- [ ] Replaced task\n");
  if (problem === "research") reviewCopy.write(dir + "/research/unrelated.md", "New research");
  if (problem !== "missing") reviewCopy.write(newReview, paymentReview(problem));
  else reviewCopy.write(dir + "/design.md", "No findings file");
  reviewCopy.commitAll("bad scope");
  const reviewedAt = reviewCopy.git("rev-parse", "HEAD");
  expect(await review({ reviewedAt })).toMatchObject({ ok: false, reason: expect.stringContaining("Preserve earlier findings") });
  expect(existsSync(pickupFile(reviewCopy.dir, isolatedRunner))).toBe(true);
}, 15000);
