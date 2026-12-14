import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { localDocsRecovery } from "../commands/resolve-docs";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { prepareSync } from "../publish/managed-sync";
import { entryMarker, receiptKey } from "../runtime/codex/entry-success";
import { enterManaged } from "../runtime/codex/managed-entry";
import { resolveSyncEntry, type ResolutionTurn } from "../runtime/codex/sync-entry";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import type { fixture, ports } from "./managed-entry";
import { claimant } from "./runtime-claim-factories";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

interface Harness {
  create(prefix: string): TestRepo;
  base: Runner;
  asyncRunner: AsyncRunner;
  setup: typeof fixture;
  bind: typeof ports;
}

const path = "docs/specs/alpha/technical.md";

async function conflict(repo: TestRepo, harness: Harness, docs: "main" | "branch") {
  const op = { ...harness.setup(repo, docs), action: "execute" } as const;
  const sends: string[] = [];
  const faults: { prepared?: () => void; creating?: () => void; lose?: boolean } = {};
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git") throw Error("Git only");
    if (argv.includes("push")) sends.push(argv.join(" "));
    const creating = argv[1] === "update-ref" && argv.includes("--stdin");
    if (creating) faults.creating?.();
    const result = harness.base.run(argv, options);
    if (argv.includes("commit-tree") && argv.includes("-p")) faults.prepared?.();
    return creating && faults.lose ? { ...result, code: 1 } : result;
  } };
  const deps = harness.bind(repo, claimant, op.generation, { runner, asyncRunner: harness.asyncRunner });
  const { cwd } = deps;
  const ready = await enterManaged(cwd, op, deps);
  if (!ready.ok) throw Error(ready.reason);
  if (ready.value.kind !== "ready") throw Error("missing ready entry");
  sends.length = 0;
  const peer = repo.clone("peer");
  peer.write(path, "incoming\n");
  peer.commitAll("incoming");
  peer.git("push", "-q", "origin", "main");
  repo.git("fetch", "-q", "origin", "main");
  repo.write(path, "local\n");
  repo.commitAll("local");
  const head = repo.git("rev-parse", "HEAD");
  const main = peer.git("rev-parse", "HEAD");
  const origin = repo.git("ls-remote", "origin");
  return { op, cwd, runner, deps, faults, origin, head, main, ready: ready.value, sends };
}

export function conflictChecks(harness: Harness) {
  resolutionChecks(harness);
  interruptedChecks(harness);
  describe("managed docs conflict", () => {
    let repo: TestRepo;
    beforeAll(() => { repo = harness.create("sync-conflict-"); });
    afterAll(() => repo.cleanup());
    test("a refusal leaves the precise committed path visible without sending", async () => {
      const f = await conflict(repo, harness, "main");
      const input = { ...f.op.target, docs: "main", head: f.head, main: f.main, expected: f.ready.expected,
        plan: { kind: "files" }, note: "Continue here.\n" } as const;
      const refused = prepareSync(gitAt(f.cwd, f.runner), input, "docs/specs/alpha/");
      expect(f.sends).toBeEmpty();
      expect(repo.git("ls-remote", "origin")).toBe(f.origin);
      expect(repo.git("rev-parse", "HEAD")).toBe(f.head);
      expect(refused).toMatchObject({ ok: false, local: { committed: [path], working: [] } });
      const other = "docs/specs/alpha/design.md";
      repo.write(other, "independent");
      repo.commitAll("independent document");
      const changed = { ...f, head: repo.git("rev-parse", "HEAD") };
      const { run, observe } = decision(changed);
      expect((await run(observe())).ok).toBeFalse();
      expect(recovery(changed)).toMatchObject({ ok: true, value: { committed: [other, path] } });
      expect(f.sends).toBeEmpty();
    }, 60_000);
  });
}

type Fixture = Awaited<ReturnType<typeof conflict>>;
const text = "incoming\nlocal\n";

function decision(f: Fixture) {
  const { board, claims } = f.deps;
  const { installations, inspectCandidate } = board;
  const candidate = (runtime: string) => installations.find(i => i.source.runtime === runtime)!.candidate;
  const { cwd, head, main, ready, op } = f;
  const selection = { own: claimant, cwd, runtime: "codex", codexRoot: candidate("codex").root,
    claudeRoot: candidate("claude").root, revision: candidate("codex").revision, selectionId: "ready" } as const;
  const request = { ...op, action: "handoff", receipt: ready.receipt } as const;
  const scope = { selection, common: join(cwd, ".git"), holder: claims.holder, request };
  const marker = entryMarker(scope, ready.intent.file, "ready", "ready", receiptKey(ready.receipt));
  if (!marker) throw Error("missing marker");
  const file = ready.intent.file + ".installed";
  writeFileSync(file, marker);
  const observe = (question?: string): ResolutionTurn => ({
    selection: { ...selection, selectionId: question ? "reply" : "request" },
    originalTurn: "request", replyTo: question ? "request" : undefined, binding: "turn",
    cwd: () => cwd, completed: async turn => turn === "ready", unchanged: () => true, current: async () => true,
    matchesRequest: input => input === "handoff alpha 1", matchesQuestion: input => input === question,
    matchesAnswer: input => input === "Yes, resolve locally",
  });
  const run = (turn: ResolutionTurn, body = text) => resolveSyncEntry(op, { head, main, path, text: body }, turn,
    { ...claims, installations, inspectCandidate });
  return { run, observe, marker, file };
}

async function ask(f: Fixture) {
  const d = decision(f);
  const response = await d.run(d.observe());
  if (!response.ok) throw Error(response.reason);
  if (response.value.kind !== "question") throw Error("missing separate decision");
  const { question } = response.value;
  expect(question).toContain(JSON.stringify(text));
  expect(question).toContain(f.head);
  expect(question).toContain(f.main);
  return { ...d, reply: d.observe(question) };
}

function recovery(f: Fixture) {
  return localDocsRecovery(f.cwd, { ...f.op.target, main: f.main }, f.runner);
}

function resolutionChecks(harness: Harness) {
  describe.each(["branch", "main"] as const)("managed docs conflict on %s", docs => {
    let repo: TestRepo;
    beforeAll(() => { repo = harness.create("local-resolution-"); });
    afterAll(() => repo.cleanup());
    test("only an exact reply retains the reviewed text for a fresh reader", async () => {
      const f = await conflict(repo, harness, docs);
      const { run, reply, file, marker } = await ask(f);
      const before = recovery(f);
      expect(before).toMatchObject({ ok: true, value: { committed: [path], working: [] } });
      if (!before.ok) throw Error(before.reason);
      expect(before.value.resolution).toBeUndefined();
      expect((await run({ ...reply, matchesAnswer: answer => answer === "Yes, sync" })).ok).toBeFalse();
      expect((await run({ ...reply, replyTo: "another" })).ok).toBeFalse();
      expect((await run({ ...reply, originalTurn: "ready", replyTo: "ready" })).ok).toBeFalse();
      unlinkSync(file);
      expect((await run(reply)).ok).toBeFalse();
      expect((await run({ ...reply, completed: async () => false })).ok).toBeFalse();
      writeFileSync(file, marker + " ");
      expect((await run(reply)).ok).toBeFalse();
      writeFileSync(file, marker);
      expect((await run(reply, "changed\n")).ok).toBeFalse();
      expect(recovery(f)).toEqual(before);
      const result = await run(reply);
      if (!result.ok) throw Error(result.reason);
      if (result.value.kind !== "local") throw Error("missing commit");
      const { commit, ref } = result.value;
      expect(recovery(f)).toMatchObject({ ok: true, value: { ref, resolution: commit, committed: [path], summary: expect.stringContaining(path) } });
      expect(repo.git("rev-parse", ref + "^1")).toBe(docs === "main" ? f.main : f.head);
      const second = repo.git("rev-parse", ref + "^2");
      if (docs === "main") expect(repo.git("show", second + ":" + path)).toBe("local");
      else expect(second).toBe(f.main);
      expect(repo.git("show", ref + ":" + path)).toBe(text.trim());
      expect(repo.git("diff", "--name-only", ref + "^1", ref)).toBe(path);
      expect(repo.git("ls-tree", ref, "src/alpha.ts") !== "").toBe(docs === "branch");
      expect((await run(reply)).ok).toBeFalse();
      expect(repo.git("rev-parse", ref)).toBe(commit);
      expect(repo.git("rev-parse", "HEAD")).toBe(f.head);
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(readFileSync(join(f.cwd, path), "utf8")).toBe("local\n");
      expect(repo.git("ls-remote", "origin")).toBe(f.origin);
      expect(f.sends).toBeEmpty();
    }, 120_000);
  });
}

const failures = ["reset", "rewind", "deleted branch", "deleted file", "independent edit", "actor", "answer", "lost reply"] as const;
type Failure = typeof failures[number];

function interrupt(repo: TestRepo, f: Fixture, event: Failure, reply: ResolutionTurn) {
  const branch = "refs/heads/" + f.op.target.branch;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const pathOnDisk = join(repo.dir, path);
  let hit = false;
  const run = () => {
    hit = true;
    switch (event) {
      case "reset": repo.git("update-ref", branch, f.op.target.head, f.head); break;
      case "rewind": remote("update-ref", "refs/heads/main", remote("rev-parse", "main^"), f.main); break;
      case "deleted branch": remote("update-ref", "-d", branch, f.op.target.head); break;
      case "deleted file": unlinkSync(pathOnDisk); break;
      case "independent edit": repo.write(path, "someone else's change\n"); break;
      case "actor": reply.selection.own = { ...claimant, id: "other" }; break;
      case "answer": reply.matchesAnswer = () => false; break;
      case "lost reply": f.faults.lose = true; break;
    }
  };
  if (event === "reset" || event === "lost reply") f.faults.creating = run;
  else f.faults.prepared = () => { if (!hit) run(); };
  return () => hit;
}

function interruptedChecks(harness: Harness) {
  describe.each([...failures])("managed docs conflict after %s", event => {
    let repo: TestRepo;
    beforeAll(() => { repo = harness.create("interrupted-resolution-"); });
    afterAll(() => repo.cleanup());
    test("a late change preserves the checkout and leaves inspectable evidence", async () => {
      const f = await conflict(repo, harness, "branch");
      const { run, reply } = await ask(f);
      const mirror = readFileSync(join(f.cwd, claimPath), "utf8");
      const index = repo.git("write-tree");
      const hit = interrupt(repo, f, event, reply);
      const refused = await run(reply);
      expect(hit()).toBeTrue();
      expect(refused.ok).toBeFalse();
      const observed = recovery(f);
      if (!observed.ok) throw Error(observed.reason);
      const { resolution, working } = observed.value;
      if (event === "lost reply") {
        expect(resolution).toBeString();
        expect(repo.git("show", resolution + ":" + path)).toBe(text.trim());
      } else expect(resolution).toBeUndefined();
      expect(repo.git("rev-parse", "HEAD")).toBe(event === "reset" ? f.op.target.head : f.head);
      expect(repo.git("write-tree")).toBe(index);
      expect(readFileSync(join(f.cwd, claimPath), "utf8")).toBe(mirror);
      if (event === "deleted file" || event === "independent edit" || event === "reset") expect(working).toContain(path);
      if (event === "deleted file") expect(existsSync(join(f.cwd, path))).toBeFalse();
      else expect(readFileSync(join(f.cwd, path), "utf8")).toBe(event === "independent edit" ? "someone else's change\n" : "local\n");
      expect(f.sends).toBeEmpty();
    }, 90_000);
  });
}
