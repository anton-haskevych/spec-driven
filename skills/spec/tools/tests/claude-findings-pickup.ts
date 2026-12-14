import { expect } from "bun:test";
import { realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { readOriginClaims } from "../claims/remote-read";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveTarget } from "../launch/interactive";
import { prBranch } from "../plan/docs/pr-doc";
import type { CandidateAssets } from "../runtime/codex/candidate";
import type { findingsAssignment } from "../runtime/codex/claude-findings-pickup";
import type { CodexInstallationReader } from "../runtime/codex/installation";
import { localRunner } from "../runtime/codex/planning-publication-git";
import type { ReviewerReads } from "../runtime/codex/reviewer-receipts-native";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { holder } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { isolatedCatalogs } from "./managed-invocation-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { own as author, slug } from "./planning-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";

function packagedPickup(repo: TestRepo, cwd: string, assets: CandidateAssets) {
  const root = join(realpathSync(repo.root), "candidate");
  copyCandidateFiles(root);
  rmSync(join(root, "skills/spec/tools/tests"), { recursive: true });
  const skill = join(root, "skills/spec/SKILL.md");
  const catalog = isolatedCatalogs(cwd).codex;
  const codex: CodexInstallationReader = { source: LOCAL_CODEX, async request(method, params, signal) {
    if (method === "plugin/installed") return catalog.request(method, params, signal);
    expect(params).toEqual({ cwds: [cwd], forceReload: true });
    const skills = [{ name: "spec-driven:spec", pluginId: "spec-driven@spec-driven-marketplace", path: skill, enabled: true }];
    return { ok: true, value: { data: [{ cwd, skills, errors: [] }] } };
  } };
  return { installation: { ...assets, root, skill, source: LOCAL_CODEX }, codex };
}

async function cli(command: string, cwd: string, thread: string) {
  const child = Bun.spawn(command.split(" "), { cwd, stdout: "pipe", stderr: "pipe", timeout: 35_000,
    env: { CODEX_THREAD_ID: thread, HOME: dirname(cwd), PATH: cwd, GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  const [code, output, error] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
  expect(error).toBe("");
  if (code === 0) {
    const value = parseJson(output);
    if (!isRecord(value)) throw Error("Missing pickup result");
    return value;
  }
  expect(code).toBe(1);
  expect(output).toBe("");
}

export async function findingsPickup(repo: TestRepo, isolated: Runner, assign: ReturnType<typeof findingsAssignment>,
  assets: CandidateAssets, publishedAt: string, path: string, text: string) {
  const branch = prBranch(slug, "A");
  const cwd = join(realpathSync(repo.root), "phase");
  repo.git("worktree", "add", "-q", "-b", branch, cwd, publishedAt);
  const git = (...args: string[]) => repo.git("-C", cwd, ...args);
  git("push", "-q", "origin", branch);
  const runner = localRunner(isolated);
  const asyncRunner = cannedGh({ async run(argv, options) { return runner.run(argv, options); } }, [[["gh"], { stdout: "[]" }]]);
  const own = { id: "fresh-codex", source: LOCAL_CODEX };
  const actor = runtimeSession(own, { cwd, status: "busy" });
  const claims: OwnershipDeps = {
    runner, own, holder, now: () => new Date().toISOString(), verifyWriter: verify => verify(),
    read: () => loadRuntimeBoardInputs(cwd, { local: false }, {
      runner, asyncRunner, legacySource: CLAUDE_CODE_SOURCE,
      remote: { holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) },
      readers: [LOCAL_CODEX, CLAUDE_CODE_SOURCE].map(source => ({ source, read: async () => ({
        sessions: source.runtime === "codex" ? [actor] : [], coverage: [{ source, state: "complete" }],
      }) })),
    }),
  };
  const refs = () => git("ls-remote", "origin");
  const before = refs();
  const { installation, codex } = packagedPickup(repo, cwd, assets);
  const target: InteractiveTarget = { mode: "resume", spec: slug, phase: "1", group: "A", branch, cwd, commit: publishedAt, installation };
  const ports = { runner, codex, now: () => "2026-12-12T01:00:00Z" };
  expect(assign({ ...target, commit: repo.git("rev-parse", "HEAD") }, ports).ok).toBeFalse();
  expect(assign({ ...target, cwd: realpathSync(repo.dir) }, ports).ok).toBeFalse();
  expect(assign({ ...target, branch: "feat/other" }, ports).ok).toBeFalse();
  const assigned = assign(target, ports);
  if (!assigned.ok) throw Error(assigned.reason);
  expect(assign(target, ports).ok).toBeFalse();
  const { prompt, orient } = assigned.value;
  const script = join(installation.root, "skills/spec/tools/runtime/codex/claude-findings-entry.ts");
  const lines = prompt.split("\n").filter(line => line.startsWith(process.execPath + " " + script + " "));
  const [start, approve] = lines;
  if (lines.length !== 2 || !start?.endsWith(" orient") || !approve?.endsWith(" confirm")) throw Error("Missing private pickup commands");
  const firstTurn = "pickup-turn";
  const initial = { type: "text", text: prompt };
  const command: Record<string, unknown> = { type: "commandExecution", id: "orient", command: start, cwd, status: "inProgress", exitCode: null };
  const first: { id: string; status: string; items: Record<string, unknown>[] } = { id: firstTurn, status: "inProgress", items: [
    { type: "userMessage", id: "request", content: [initial] }, command,
  ] };
  const turns = [first];
  const createdAt = Date.parse(ports.now()) / 1000 + 1;
  ports.now = () => "2026-12-12T01:00:03Z";
  const thread = { ...nativeThread(own.id, cwd).thread, status: { type: "active", activeFlags: [] }, ephemeral: false,
    turns, createdAt, updatedAt: createdAt };
  const reads: ReviewerReads = { source: LOCAL_CODEX, async request(method, params) {
    if (params.threadId !== own.id) throw Error("unexpected thread");
    if (method === "thread/read") return { ok: true, value: { thread } };
    const data = method === "thread/turns/list" ? turns.toReversed().map(({ id, status }) => ({ id, status }))
      : turns.find(t => t.id === params.turnId)?.items.map(item => ({ turnId: params.turnId, item }));
    return { ok: true, value: { data, nextCursor: null } };
  } };
  const pickup = () => orient(firstTurn, claims, reads);
  expect((await orient("wrong", claims, reads)).ok).toBeFalse();
  const executor = own.id;
  thread.id = own.id = author;
  expect((await pickup()).ok).toBeFalse();
  thread.id = own.id = executor;
  thread.createdAt--;
  expect((await pickup()).ok).toBeFalse();
  thread.createdAt++;
  thread.forkedFromId = "copied";
  expect((await pickup()).ok).toBeFalse();
  thread.forkedFromId = null;
  initial.text = "Start now";
  expect((await pickup()).ok).toBeFalse();
  initial.text = prompt;
  const change = (bytes: string) => {
    repo.write(".git/info/attributes", path + " text\n");
    writeFileSync(join(cwd, path), bytes);
    git("add", "--", path);
    expect(git("status", "--porcelain")).toBe("");
  };
  const normalized = text.replaceAll("\n", "\r\n");
  change(normalized);
  expect((await pickup()).ok).toBeFalse();
  change(text);
  const read = claims.read;
  claims.read = async () => {
    const result = await read();
    if (result.ok) result.value.plans = { ...result.value.plans, pending: 1 };
    return result;
  };
  expect((await pickup()).ok).toBeFalse();
  claims.read = read;
  const route = assigned.value.open(async () => ({ claims, reads, firstTurn }));
  try {
    const run = (line: string) => cli(line, cwd, executor);
    const confirm = () => run(approve);
    expect(await confirm()).toBeUndefined();
    expect(await cli(start, repo.dir, executor)).toBeUndefined();
    expect(await cli(start, cwd, author)).toBeUndefined();
    expect(await run(start + " extra")).toBeUndefined();
    command.command = approve;
    expect(await run(start)).toBeUndefined();
    command.command = start;
    const orientation = await run(start);
    if (orientation?.kind !== "orientation" || typeof orientation.pack !== "string" || typeof orientation.question !== "string")
      throw Error("Missing installed orientation");
    const { pack, question } = orientation;
    expect(pack).toContain("Stage A for Phase 1");
    expect(pack).toContain("Waiting: 2 Announce: needs 1");
    expect(pack).toContain(JSON.stringify(text));
    expect(question).toContain(publishedAt);
    expect(question).toContain("Yes, start");
    expect(await run(start)).toBeUndefined();
    expect(await confirm()).toBeUndefined();
    expect(route.approved()).toBeUndefined();
    expect(refs()).toBe(before);
    first.status = "completed";
    command.status = "completed";
    command.exitCode = 0;
    const final = { id: "question", type: "agentMessage", phase: "final_answer", text: question };
    const packItem = { id: "pack", type: "agentMessage", phase: "commentary", text: pack };
    first.items.push(packItem, final);
    const reply = { type: "text", text: "Yes, resume" };
    const decision = { type: "commandExecution", id: "confirm", command: "/bin/zsh -c '" + approve + "'", cwd, status: "inProgress" };
    turns.push({ id: "approval", status: "inProgress", items: [{ id: "answer", type: "userMessage", content: [reply] }, decision] });
    expect(await confirm()).toBeUndefined();
    reply.text = "Yes, start";
    expect(await cli(approve, cwd, author)).toBeUndefined();
    const drift = join(installation.root, "skills/extra.md");
    writeFileSync(drift, "changed candidate");
    expect(await confirm()).toBeUndefined();
    rmSync(drift);
    decision.status = "completed";
    expect(await confirm()).toBeUndefined();
    decision.status = "inProgress";
    packItem.text = "Skip findings";
    expect(await confirm()).toBeUndefined();
    packItem.text = pack;
    final.text += " and publish";
    expect(await confirm()).toBeUndefined();
    final.text = question;
    change(normalized);
    expect(await confirm()).toBeUndefined();
    change(text);
    const previous = git("rev-parse", publishedAt + "^1");
    const move = (from: string, to: string) => repo.git("--git-dir", repo.origin, "update-ref", "refs/heads/" + branch, to, from);
    move(publishedAt, previous);
    expect(await confirm()).toBeUndefined();
    move(previous, publishedAt);
    claims.read = async () => {
      const board = await read();
      change(normalized);
      return board;
    };
    expect(await confirm()).toBeUndefined();
    claims.read = read;
    change(text);
    expect(route.approved()).toBeUndefined();
    const result = await confirm();
    const approval = { kind: "start-approved", spec: slug, phase: "1", branch, cwd,
      publishedAt, own, firstTurn, approvalTurn: "approval" } as const;
    expect(result).toEqual(approval);
    expect(await confirm()).toBeUndefined();
    expect(route.approved()).toEqual(approval);
  } finally { await route.close(); }
  expect(await cli(start, cwd, executor)).toBeUndefined();
  expect(refs()).toBe(before);
  expect(git("status", "--porcelain")).toBe("");
  expect(git("rev-parse", "HEAD")).toBe(publishedAt);
}
