import { expect } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { planClaudeReview, type ClaudeReviewHost, type ClaudeReviewPlan } from "../runtime/codex/managed-claude-review";
import type { RuntimeSession } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { preparedAuthor } from "./codex-author-bridge-cases";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { slug } from "./planning-fixture";
import { asyncStubRunner } from "./stub-runner";

export async function approvedInvitation(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const f = await preparedAuthor(repo, pilot, runner);
  const { host, transition, author, turn, publish, receipt } = f;
  const { root, version } = host.assets;
  const { author: ref, cwd, original } = author.scope;
  const catalog = asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([
    { id: "spec-driven@spec-driven-marketplace", scope: "project", projectPath: original, enabled: true, installPath: root, version },
  ]) }]]);
  const sessions: RuntimeSession[] = [{ ref, cwd, status: "busy", changedFrom: "updatedAt", observedAt: host.now(), changedAt: host.now() }];
  const effects: string[][] = [];
  const deps: ClaudeReviewHost = {
    ...host, catalog,
    runner: { run(argv, options) {
      if (argv[0] !== "git" || argv.some(arg => ["push", "fetch", "checkout", "merge", "commit", "add", "update-ref"].includes(arg))) {
        effects.push([...argv]);
        throw Error("unexpected effect");
      }
      return runner.run(argv, options);
    } },
    async refreshSessions() {
      return { ok: true, value: { sessions, coverage: [ref.source, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" })) } };
    },
  };
  const ask = () => planClaudeReview(transition, { action: "ask" }, deps);
  const reviewTurn = "choose-claude";
  const confirm = () => planClaudeReview(transition, { action: "confirm", reviewTurn }, deps);
  expect((await ask()).ok).toBe(false);

  // Seed only the disposable bare fixture and its receipt. No send or launch.
  f.approvePublication();
  const draft = parseJson(f.draft);
  if (!isRecord(draft) || !isRecord(draft.project)) throw Error("missing fixture snapshot");
  const saved = JSON.stringify({ project: draft.project, head: transition.head, publish, turn,
    digest: f.prepared.slice("prepared ".length), state: "published" });
  f.remote("fetch", "-q", pilot.dir, publish + ":refs/heads/main");
  writeFileSync(receipt, saved);
  expect((await ask()).ok).toBe(false); // original still on the pre-publication commit
  repo.git("pull", "--ff-only", "origin", "main");
  const mergeHead = join(original, ".git", "MERGE_HEAD");
  writeFileSync(mergeHead, repo.git("rev-parse", "HEAD") + "\n", { flag: "wx" });
  try {
    expect(repo.git("status", "--porcelain")).toBe("");
    expect((await ask()).ok).toBe(false);
  } finally { unlinkSync(mergeHead); }
  const asked = await ask();
  if (!asked.ok || asked.value.kind !== "question") throw Error("missing Claude decision");
  const { question } = asked.value;
  expect(question).toContain(publish);
  expect(question).not.toMatch(/reply exactly|Invite Claude [a-f0-9]/);
  const answer = "Review " + slug + " with Claude.";
  expect((await confirm()).ok).toBe(false);
  author.questions.set(turn, question);
  author.turns[0]!.status = "completed";
  author.turns.unshift({ id: reviewTurn, status: "inProgress" });
  author.messages.set(reviewTurn, f.reply);
  expect((await confirm()).ok).toBe(false);
  author.messages.set(reviewTurn, answer);
  const confirmed = await confirm();
  if (!confirmed.ok || confirmed.value.kind !== "invitation-only") throw Error("expected an invitation plan");
  const plan: ClaudeReviewPlan = confirmed.value;
  expect(plan).toEqual({
    kind: "invitation-only", publicationTurn: turn, reviewTurn, author: ref,
    receiptDigest: Bun.CryptoHasher.hash("sha256", saved, "hex"),
    target: { cwd: original, spec: slug, branch: "main", commit: publish },
    reviewer: { kind: "fresh-root", source: CLAUDE_CODE_SOURCE,
      installation: { ...host.assets, enabled: true, id: "spec-driven@spec-driven-marketplace" } },
    entry: { prompt: "/spec-driven:spec review " + slug, skill: join(root, "skills/spec/SKILL.md"), procedure: join(root, "skills/spec/review.md") },
  });
  expect(plan.target.commit).not.toBe(transition.head);
  expect(repo.git("ls-tree", "HEAD", "--", "cart.ts")).toBe("");
  expect(pilot.git("show", "HEAD:cart.ts")).toBe("local implementation");

  return { f, sessions, deps, effects, plan, confirm, confirmed, question, saved, catalog };
}

export async function claudeReviewPlan(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const { f, sessions, deps, effects, plan, confirm, confirmed, question, saved, catalog } = await approvedInvitation(repo, pilot, runner);
  const { author, turn, receipt, publish, transition } = f;
  const { reviewTurn, target: { cwd: original }, author: ref } = plan;
  for (const id of [turn, author.decisions[2]!.turn]) {
    const originalReply = author.messages.get(id)!;
    author.messages.set(id, "No.");
    expect((await confirm()).ok).toBe(false);
    author.messages.set(id, originalReply);
  }
  author.questions.set(turn, question + " Publish too.");
  expect((await confirm()).ok).toBe(false);
  author.questions.set(turn, question);
  sessions.push({ ...sessions[0]!, ref: legacyClaudeRef("occupied"), cwd: original });
  expect((await confirm()).ok).toBe(false);
  sessions.pop();
  for (const invalid of [saved + "\n", saved.replace('"published"', '"pending"'), saved.replace(turn, reviewTurn)]) {
    writeFileSync(receipt, invalid);
    expect((await confirm()).ok).toBe(false);
  }
  writeFileSync(receipt, saved);
  const refresh = deps.refreshSessions;
  deps.refreshSessions = async () => ({ ok: true, value: { sessions, coverage: [{ source: ref.source, state: "complete" }] } });
  expect((await confirm()).ok).toBe(false);
  deps.refreshSessions = refresh;
  deps.catalog = asyncStubRunner([]);
  expect((await confirm()).ok).toBe(false);
  deps.catalog = catalog;
  author.author.thread.forkedFromId = "copied";
  expect((await confirm()).ok).toBe(false);
  author.author.thread.forkedFromId = null;
  let reads = 0;
  deps.refreshSessions = async () => {
    if (++reads === 2) writeFileSync(f.snapshot, "{}");
    return refresh();
  };
  expect((await confirm()).ok).toBe(false);
  expect(reads).toBe(2);
  writeFileSync(f.snapshot, f.draft);
  deps.refreshSessions = refresh;
  expect(await confirm()).toEqual(confirmed);
  repo.write("keep.txt", "preserve");
  expect((await confirm()).ok).toBe(false);
  expect(repo.git("status", "--porcelain")).toBe("?? keep.txt");
  expect(f.tip()).toBe(publish);
  expect(f.head()).toBe(transition.head);
  expect(readFileSync(receipt, "utf8")).toBe(saved);
  expect(effects).toEqual([]);
  expect(catalog.calls.every(call => call.cwd === original)).toBe(true);
}
