import { expect } from "bun:test";
import { mkdtempDisposableSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { preparePublication } from "../publish/managed-handoff";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { FILES_ONLY } from "../plan/read-plans";
import type { SessionSnapshot } from "../runtime/sessions";
import type { ReviewHost } from "../runtime/codex/managed-review";
import { publishManagedReview, type ConfirmedReviewer } from "../runtime/codex/managed-review-result";
import { sessionKey } from "../runtime/identity";
import { observations } from "./claims-managed-fixture";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import type { TestRepo } from "./git-repo";
import { marker } from "./installed-file-proof-catalogs";
import type { ReadLocalApproval } from "./managed-review-local";
import { inviteReviewTrial } from "./managed-review-controller";
import { runAssignmentCommands } from "./managed-review-assignment-fixture";
import { reviewSocket } from "./managed-review-socket-fixture";
import { resultFixture } from "./managed-review-result-fixture";

async function invite(repo: TestRepo, runner: Runner, approval: ConfirmedReviewer["invitation"], socket: ReturnType<typeof reviewSocket>,
  observe: () => SessionSnapshot) {
  const { publication, reviewer } = approval.scope;
  const { author: own, spec, common, cwd, head, holder, generation, originKey } = publication;
  publication.branch = repo.git("branch", "--show-current");
  const home = join(common, "fixture-home");
  const path = ".git/fixture-home/projects/-work/" + own.id + ".jsonl";
  repo.write(path, "");
  const turns = nativeTurns(join(cwd, path), cwd, own.id);
  approval.publicationTurn = turns.user("Publish the approved plan.");
  turns.final("Published.");
  approval.reviewTurn = turns.user("Review checkout in a fresh Codex session.");
  const observed = observations(cwd, own);
  const inputs: RuntimeBoardInputs = { ...observed, remoteDocuments: [], thisHost: holder.host, plans: FILES_ONLY,
    base: { ...observed.base, sha: head, fetch: { ok: true, value: undefined } },
    worktrees: observed.worktrees.map(t => ({ ...t, head, branch: publication.branch })),
    snapshot: { sessions: [runtimeSession(own, { cwd, status: "busy" })],
      coverage: [own.source, LOCAL_CODEX].map(source => ({ source, state: "complete" })) },
  };
  const author: ReviewHost = {
    reviewSessions: async () => ({ ok: true, value: observe() }),
    runner, own, holder, generation, home,
    caller: { kind: "claude-entry", cwd, common, gitDir: common, assetsAtEntry: reviewer.installation, scope: "project",
      ref: own, pid: 123, procStart: "fixture", selectionId: "entry" },
    pin: { originKey, branch: "refs/heads/" + publication.branch, head, instances: [], codex: reviewer.installation },
    read: async () => ({ ok: true, value: inputs }), refreshSessions: async () => ({ ok: true, value: inputs.snapshot }),
  };
  const root = realpathSync(repo.root);
  const start = (candidate = author) => inviteReviewTrial(root, spec, candidate, { read: async () => ({ ok: true, value: approval }) }, socket.daemon);
  await expect(start()).rejects.toThrow();
  writeFileSync(join(root, ".spec-driven-file-proof"), marker, { flag: "wx" });
  using external = mkdtempDisposableSync(join(tmpdir(), "spec-review-unverified-"));
  const supplied = join(realpathSync(external.path), ".claude");
  renameSync(home, supplied);
  await expect(start({ ...author, home: supplied })).rejects.toThrow("Recheck the pilot");
  renameSync(supplied, home);
  const trial = await start();
  const { entry, status } = trial;
  expect(entry.request).toEqual({ mode: "review", name: spec });
  expect(status).toContain("Total");
  return trial;
}

type Delivery = "userMessage" | "commandExecution" | "local" | "confirmed";
const lostAcknowledgement = { ok: false, reason: "Upload uncertain. Check the exact published review before retrying." } as const;

export async function checkManagedReviewResult(repo: TestRepo, runner: Runner, docs: "branch" | "main", delivery: Delivery) {
  const socket = reviewSocket(repo.root);
  try {
    await roundTrip(repo, runner, docs, delivery, socket);
    expect(new Set(socket.methods)).toEqual(new Set(["initialize", "initialized", "thread/loaded/list",
      "thread/read", "thread/turns/list", "thread/items/list"]));
  } finally { await socket.stop(); }
}

async function roundTrip(repo: TestRepo, runner: Runner, docs: "branch" | "main", delivery: Delivery,
  socket: ReturnType<typeof reviewSocket>) {
  repo.git("remote", "set-url", "origin", realpathSync(repo.origin));
  const dir = "docs/specs/checkout/";
  const earlier = dir + "reviews/2026-11-01-original.md";
  repo.write(earlier, "Earlier findings.");
  repo.write(".claude/agents/integration-architect.md", "Check totals.");
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + "\n---\n");
  repo.write(dir + "CLAUDE.md", "# Checkout");
  repo.write(dir + "progress.md", "- [ ] Phase 1 — Total → phases/phase-1.md\n");
  repo.write(dir + "phases/phase-1.md", "## Deliverables\n- [ ] Work\n");
  repo.commitAll("approved plan");
  repo.git("push", "-q", "origin", "main");
  if (docs === "branch") {
    repo.git("switch", "-q", "-c", "review/checkout");
    repo.git("push", "-q", "-u", "origin", "review/checkout");
  }
  const base = repo.git("rev-parse", "HEAD");
  const originalRefs = repo.git("--git-dir", repo.origin, "show-ref");
  const commands = delivery !== "userMessage";
  const attempts: string[][] = [];
  const trialRunner: Runner = { run(argv, options) {
    if (argv[1] !== "push" || delivery !== "confirmed") return runner.run(argv, options);
    attempts.push([...argv]);
    if (options?.env?.GIT_ALLOW_PROTOCOL !== "file" || argv.at(-2) !== realpathSync(repo.origin))
      throw Error("Expected the disposable bare origin");
    const result = runner.run(argv, options);
    return docs === "main" ? { code: 1, stdout: "", stderr: "lost acknowledgement" } : result;
  } };
  const f = await resultFixture(repo.dir, runner, base, {
    commands, socket, invite: (approval, observe) => invite(repo, trialRunner, approval, socket, observe),
    deliver: commands ? runAssignmentCommands : undefined,
  });
  expect(f.panel.panel.pickup.outgoing).toBe(sessionKey(f.invitation.scope.publication.author));
  expect(f.panel.reports.map(report => report.role)).toEqual(f.panel.result.seats.map(row => row.role));
  expect(f.panel.reports).toHaveLength(9);
  expect(f.panel.reports.every(report => !!report.delivery === commands)).toBeTrue();
  expect(repo.git("rev-parse", "HEAD")).toBe(base);
  expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(originalRefs);
  expect(repo.git("status", "--porcelain")).toBe("");
  const file = dir + f.panel.draft.path;
  if (delivery === "confirmed") {
    await confirmedRoundTrip(repo, f, docs, attempts, originalRefs, file);
    return;
  }
  if (delivery === "local") {
    await localRoundTrip(repo, f, base, earlier, file);
    expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(originalRefs);
    return;
  }
  repo.write(file, f.panel.draft.text);
  repo.commitAll("review");
  const sha = repo.git("rev-parse", "HEAD");
  f.scope.destination = repo.git("symbolic-ref", "HEAD");
  f.scope.reviewedAt = sha;
  f.scope.publishedAt = sha;
  expect((await f.receive()).ok).toBeFalse();
  if (docs === "main") {
    const snapshot = preparePublication(gitAt(repo.dir, runner), {
      spec: "checkout", specDir: dir, board: false, docs, defaultBranch: "main", handoffFiles: [file],
    });
    if (!snapshot.ok || !snapshot.value.publish) throw Error("cannot prepare publication");
    f.scope.publishedAt = snapshot.value.publish;
  }
  let pushes = 0;
  const boundRunner = f.authority.runner;
  f.authority.runner = { run(argv, options) {
    const result = boundRunner.run(argv, options);
    if (argv[1] !== "push") return result;
    pushes++;
    return docs === "main" ? { code: 1, stdout: "", stderr: "disconnected" } : result;
  } };
  const send = () => publishManagedReview(f.scope, f.publication.turn, f.authority);
  expect((await publishManagedReview(f.scope, f.invitation.reviewTurn, f.authority)).ok).toBeFalse();
  const approved = structuredClone(f.publication);
  f.authority.publication = async () => ({ ok: true, value: approved });
  f.scope.destination = "refs/heads/other";
  expect((await send()).ok).toBeFalse();
  f.scope.destination = approved.scope.destination;
  const original = f.confirmation.reviewer;
  f.confirmation.reviewer = { ...original, id: "substitute" };
  expect((await send()).ok).toBeFalse();
  f.confirmation.reviewer = original;
  const flag = join(repo.root, ".spec-driven-file-proof");
  writeFileSync(flag, "withdrawn");
  expect((await send()).ok).toBeFalse();
  writeFileSync(flag, marker);
  const first = f.panel.reports[0]!;
  first.text += "Altered.";
  expect((await send()).ok).toBeFalse();
  first.text = first.text.replace("Altered.", "");
  if (commands) {
    const row = f.rows.get("council-1")![0]!;
    const command = row.item;
    row.item = { ...command, aggregatedOutput: String(command.aggregatedOutput).slice(0, -1) };
    expect((await send()).ok).toBeFalse();
    row.item = command;
    const reports = f.rows.get("e")!;
    const report = reports.pop()!;
    expect((await send()).ok).toBeFalse();
    reports.push(report, { ...report, item: { ...report.item, id: "second" } });
    expect((await send()).ok).toBeFalse();
    reports.pop();
  }
  expect(pushes).toBe(0);
  expect(await send()).toEqual(docs === "main" ? lostAcknowledgement : { ok: true, value: f.scope.publishedAt });
  expect(pushes).toBe(1);
  expect((await send()).ok).toBeFalse();
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const result = await f.receive();
  if (!result.ok) throw Error(result.reason);
  expect(result.value.artifact).toEqual(f.record);
  expect(result.value.specialists).toHaveLength(5);
  expect(await f.receive()).toEqual(result);
  expect(pushes).toBe(1);
  expect(refs()).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(repo.git("show", "HEAD:" + earlier)).toBe("Earlier findings.");
  repo.write(earlier, "Changed.");
  repo.git("add", "--", earlier);
  repo.git("commit", "-q", "--amend", "--no-edit");
  f.scope.reviewedAt = repo.git("rev-parse", "HEAD");
  expect((await f.receive()).ok).toBeFalse();
  expect(refs()).toBe(before);
}

async function localRoundTrip(repo: TestRepo, f: Awaited<ReturnType<typeof resultFixture>>, base: string, earlier: string, file: string) {
  const pending = f.pending;
  if (!pending) throw Error("Missing pending findings");
  const { scope, confirm } = pending;
  const approval = { scope: structuredClone(scope), approved: true, unanswered: false, turn: crypto.randomUUID() } as const;
  const read: ReadLocalApproval = async () => ({ ok: true, value: structuredClone(approval) });
  expect((await confirm(async () => ({ ok: false, reason: "missing" }))).ok).toBeFalse();
  for (const turn of [f.invitation.publicationTurn, f.invitation.reviewTurn, f.confirmation.firstTurn, "turn-b"]) {
    expect((await confirm(async () => ({ ok: true, value: { ...approval, turn } }))).ok).toBeFalse();
  }
  const altered = structuredClone(approval);
  altered.scope.artifact.text += "Extra finding.";
  expect((await confirm(async () => ({ ok: true, value: altered }))).ok).toBeFalse();
  let count = 0;
  expect((await confirm(async () => ++count < 3 ? read() : { ok: false, reason: "withdrawn" })).ok).toBeFalse();
  expect(count).toBe(3);

  const council = f.rows.get("council-1")!;
  const final = council.pop()!;
  expect((await confirm(read)).ok).toBeFalse();
  council.push(final);
  const events = f.rows.get(f.confirmation.reviewer.id)!.filter(row => row.item.agentThreadId === "b");
  expect(events).toHaveLength(2);
  for (const row of events) row.item.agentThreadId = "replacement";
  expect((await confirm(read)).ok).toBeFalse();
  for (const row of events) row.item.agentThreadId = "b";
  expect(repo.git("rev-parse", "HEAD")).toBe(base);
  expect(repo.git("status", "--porcelain")).toBe("");

  const local = await confirm(read);
  if (!local.ok) throw Error(local.reason);
  const { reviewedAt, inspect } = local.value;
  expect(repo.git("rev-parse", "HEAD")).toBe(reviewedAt);
  expect(repo.git("rev-list", "--parents", "-1", reviewedAt)).toBe(reviewedAt + " " + base);
  expect(repo.git("diff", "--name-status", base, reviewedAt)).toBe("A\t" + file);
  expect(repo.git("show", "HEAD:" + earlier)).toBe("Earlier findings.");
  expect((await confirm(read)).ok).toBeFalse();
  const received = await inspect();
  if (!received.ok) throw Error(received.reason);
  expect(received.value).toMatchObject({ kind: "local-findings", artifact: f.record, reviewedAt, head: base,
    author: f.invitation.scope.publication.author, reviewer: f.confirmation.reviewer });
  expect(received.value.specialists).toHaveLength(5);
  expect(received.value.seats).toHaveLength(9);
  expect(received.value).not.toHaveProperty("publishedAt");
  expect(received.value).not.toHaveProperty("approved");
  expect(JSON.stringify(received.value)).not.toContain("Private advice.");
  const snapshot = f.recipient.snapshot;
  const [requester, reviewer] = snapshot.sessions;
  f.recipient.snapshot = { ...snapshot, sessions: [{ ...requester!, ref: { ...requester!.ref, id: "new" } }, reviewer!] };
  expect((await inspect()).ok).toBeFalse();
  f.recipient.snapshot = snapshot;
  const report = f.rows.get("e")!.at(-1)!.item;
  const original = report.id;
  report.id = "later";
  expect((await inspect()).ok).toBeFalse();
  report.id = original;
  expect(await inspect()).toEqual(received);
  expect(repo.git("status", "--porcelain")).toBe("");
  repo.write(file, "altered");
  expect((await inspect()).ok).toBeFalse();
  expect(repo.git("rev-parse", "HEAD")).toBe(reviewedAt);
}

async function confirmedRoundTrip(repo: TestRepo, f: Awaited<ReturnType<typeof resultFixture>>, docs: "branch" | "main",
  attempts: string[][], originalRefs: string, file: string) {
  const pending = f.pending;
  if (!pending) throw Error("Missing pending findings");
  const localDecision = { scope: structuredClone(pending.scope), approved: true, unanswered: false, turn: crypto.randomUUID() } as const;
  const absent = { ok: false, reason: "withdrawn" } as const;
  let localApproved = true;
  const local = await pending.confirm(async () => localApproved ? { ok: true, value: localDecision } : absent);
  if (!local.ok) throw Error(local.reason);
  const { reviewedAt, inspect } = local.value;
  const base = f.invitation.scope.publication.head;
  expect(local.value).not.toHaveProperty("preparePublication");
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const destination = repo.git("symbolic-ref", "HEAD");
  expect(repo.git("diff", "--name-status", base, reviewedAt)).toBe("A\t" + file);
  const inspected = await inspect();
  if (!inspected.ok) throw Error(inspected.reason);
  const { preparePublication } = inspected;

  const snapshot = f.recipient.snapshot;
  const [requester, reviewer] = snapshot.sessions;
  const replaced = { ...snapshot, sessions: [{ ...requester!, ref: { ...requester!.ref, id: crypto.randomUUID() } }, reviewer!] };
  f.recipient.snapshot = replaced;
  expect(await inspect()).not.toHaveProperty("preparePublication");
  expect((await preparePublication()).ok).toBeFalse();
  f.recipient.snapshot = snapshot;
  const prepared = await preparePublication();
  if (!prepared.ok) throw Error(prepared.reason);
  const { scope, send, receive } = prepared.value;
  expect((await preparePublication()).ok).toBeFalse();
  const { publishedAt } = scope;
  expect(scope).toEqual({ action: "publish-review", reviewedAt, publishedAt, destination,
    artifact: inspected.value.artifact, confirmation: localDecision.scope.confirmation });
  expect(publishedAt === reviewedAt).toBe(docs === "branch");
  expect(repo.git("diff", "--name-status", base, publishedAt)).toBe("A\t" + file);
  expect((await receive()).ok).toBeFalse();

  const decision = { scope: structuredClone(scope), approved: true, unanswered: false, turn: crypto.randomUUID() } as const;
  let approved = true;
  const read: Parameters<typeof send>[0] = async () => approved ? { ok: true, value: decision } : absent;
  expect((await send(async () => absent)).ok).toBeFalse();
  for (const turn of [f.invitation.publicationTurn, f.invitation.reviewTurn, f.confirmation.firstTurn, "turn-b",
    localDecision.turn, localDecision.turn.toUpperCase().replaceAll("-", "")]) {
    expect((await send(async () => ({ ok: true, value: { ...decision, turn } }))).ok).toBeFalse();
  }
  scope.destination = "refs/heads/substitute";
  expect((await send(async () => ({ ok: true, value: { ...decision, scope } }))).ok).toBeFalse();
  localApproved = false;
  expect((await send(read)).ok).toBeFalse();
  localApproved = true;
  f.recipient.snapshot = replaced;
  expect((await send(read)).ok).toBeFalse();
  f.recipient.snapshot = snapshot;
  const specialist = f.rows.get("b")!;
  const report = specialist.pop()!;
  expect((await send(read)).ok).toBeFalse();
  specialist.push(report);
  let readings = 0;
  expect((await send(async () => ++readings === 3 ? absent : read())).ok).toBeFalse();
  expect(readings).toBe(3);

  const substitute = repo.git("commit-tree", reviewedAt + "^{tree}", "-p", base, "-m", "same file, different commit");
  readings = 0;
  expect((await send(async () => {
    if (++readings === 3) repo.git("update-ref", "HEAD", substitute, reviewedAt);
    return read();
  })).ok).toBeFalse();
  expect(repo.git("rev-parse", "HEAD")).toBe(substitute);
  expect((await inspect()).ok).toBeFalse();
  repo.git("update-ref", "HEAD", reviewedAt, substitute);
  expect(attempts).toHaveLength(0);
  expect(refs()).toBe(originalRefs);

  expect(await send(read)).toEqual(docs === "main" ? lostAcknowledgement : { ok: true, value: reviewedAt });
  expect(attempts).toHaveLength(1);
  expect(attempts[0]!.at(-1)).toBe(publishedAt + ":" + destination);
  expect(refs()).toBe(originalRefs.replace(base + " " + destination, publishedAt + " " + destination));
  expect((await send(read)).ok).toBeFalse();
  approved = false;
  expect((await receive()).ok).toBeFalse();
  approved = true;
  localApproved = false;
  expect((await receive()).ok).toBeFalse();
  localApproved = true;
  f.recipient.snapshot = replaced;
  expect((await receive()).ok).toBeFalse();
  f.recipient.snapshot = snapshot;
  repo.git("update-ref", "HEAD", substitute, reviewedAt);
  expect((await receive()).ok).toBeFalse();
  repo.git("update-ref", "HEAD", reviewedAt, substitute);
  const result = await receive();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toEqual({ ...inspected.value, kind: "findings", destination, publishedAt });
  expect(await receive()).toEqual(result);
  expect(attempts).toHaveLength(1);
  expect(repo.git("rev-parse", "HEAD")).toBe(reviewedAt);
  expect(repo.git("status", "--porcelain")).toBe("");
}
