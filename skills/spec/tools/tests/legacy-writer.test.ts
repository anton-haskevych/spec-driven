import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { removeIfUnchanged } from "../claims/atomic-file";
import type { Runner } from "../core/run";
import { dropEntry, listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { dispatchLegacy, legacyEffect, legacyWriterRefusal } from "../runtime/legacy-writer";
import type { SessionSnapshot } from "../runtime/sessions";
import { activateWriter } from "../runtime/writer-contract";
import { withWorkspaceLease } from "../workspaces/coordination";
import { gitStub, notARepoRunner } from "./stub-runner";
import { claimant, claimDocument, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree.cleanup());

test("a legacy operation cannot enter unknown or upgraded ownership state", () => {
  tree = createTree();
  const dir = realpathSync(tree.root);
  const runner = gitStub({ commonDir: dir });
  expect(legacyWriterRefusal(dir, runner)).toBeUndefined();
  tree.write("spec-board/claims/alpha#1.json", JSON.stringify(claimDocument().record));
  expect(legacyWriterRefusal(dir, runner)).toContain("managed");
  tree.write("spec-board/claims/alpha#1.json", JSON.stringify({ spec: "alpha", phase: "1", workspace: dir, sessionId: "s", claimedAt: "now" }));
  expect(legacyWriterRefusal(dir, runner)).toBeUndefined();
  tree.write("spec-board/writer-floor.json", "{}");
  expect(legacyWriterRefusal(dir, runner)).toBeDefined();
});

function fixture() {
  tree = createTree();
  const dir = realpathSync(tree.root);
  const commonDir = join(dir, ".git");
  const runner = gitStub({ commonDir, answers: [
    [["git", "remote"], { stdout: "" }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + dir + "\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" }],
  ] });
  return { dir, runner, commonDir };
}

function activation({ dir: projectDir, runner }: ReturnType<typeof fixture>) {
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const candidate = { root, version: "candidate", revision: "sha256:" + "a".repeat(64) };
  const installations = [codexSource, claudeSource].map((source) => ({ source, candidate }));
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(claimant, { cwd: projectDir })],
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
  };
  return withWorkspaceLease(projectDir, runner, async (verifyLease) => {
    const ctx = {
      projectDir, runner, own: claimant, installations, verifyLease,
      inspectCandidate: () => ({ ok: true, value: candidate } as const),
      refreshSessions: async () => ({ ok: true, value: snapshot } as const),
    };
    return activateWriter(ctx, snapshot, true);
  });
}

test("activation cannot pass an admitted Claude write that queues after a delay", async () => {
  const project = fixture();
  const { dir, runner, commonDir } = project;
  const outbox = outboxDir(commonDir);
  const resume = Promise.withResolvers<void>();
  const pending = legacyEffect(dir, runner, async () => {
    await resume.promise;
    return queueIntent(outbox, { command: "answer", args: {}, session: undefined }, new Date());
  });
  const attempt = await activation(project);
  resume.resolve();
  expect(await pending).toEqual({ ok: true, value: 1 });
  expect(listOutbox(outbox)).toHaveLength(1);
  expect(attempt).toMatchObject({ ok: false, reason: expect.stringContaining("legacy") });
  expect(existsSync(join(commonDir, "spec-board/writer-floor.json"))).toBeFalse();
  expect(await activation(project)).toMatchObject({ ok: false, reason: expect.stringContaining("outbox") });
  expect(dropEntry(outbox, 1)).toBeTrue();
  expect((await activation(project)).ok).toBeTrue();
  expect((await legacyEffect(dir, runner, async () => "sent")).ok).toBeFalse();
});

const effects = [
  "launch execute a 1", "crew launch", "crew tick", "crew start", "crew tick --no-launch",
  "session end", "context resume a", "trees place a 1", "trees prune --auto", "trees prune --auto --wait",
  "page", "page --serve", "page --json --serve",
  "claim release a", "record sync", "plan apply a", "join a", "phase tick a", "pr status", "question answer a", "card add",
];

test("an active launch blocks activation but allows context reads and unrelated claims", async () => {
  const project = fixture();
  const { dir, runner } = project;
  const release = Promise.withResolvers<string>();
  const launch = dispatchLegacy(dir, ["launch", "execute", "a", "1"], runner, () => release.promise, { refusal: "none" });
  try {
    for (const args of [["context", "resume", "b"], ["claim", "take", "b", "2"], ["crew", "check"]]) {
      expect(await dispatchLegacy(dir, args, runner, async () => "ready", { refusal: "none" })).toBe("ready");
    }
    expect((await activation(project)).ok).toBeFalse();
  } finally { release.resolve("started"); }
  expect(await launch).toBe("started");
  expect((await activation(project)).ok).toBeTrue();
});

test("a nested effect keeps its own receipt after the dispatcher exits", async () => {
  const project = fixture();
  const { dir, runner } = project;
  const resume = Promise.withResolvers<string>();
  const send = () => legacyEffect(dir, runner, () => resume.promise);
  const pending: ReturnType<typeof send>[] = [];
  await dispatchLegacy(dir, ["crew", "tick"], runner, async () => {
    pending.push(send());
    return "tick";
  }, { refusal: "none" });
  const attempt = await activation(project);
  resume.resolve("sent");
  expect(await pending[0]).toEqual({ ok: true, value: "sent" });
  expect(attempt.ok).toBeFalse();
  expect((await activation(project)).ok).toBeTrue();
});

test("legacy effects refuse a floor published between preflight and admission", async () => {
  const { dir, runner } = fixture();
  const racing: Runner = {
    run(args, opts) {
      if (runner.calls.length === 1) tree.write(".git/spec-board/writer-floor.json", "{}");
      return runner.run(args, opts);
    },
  };
  const result = await legacyEffect(dir, racing, async () => { throw Error("unexpected write"); });
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("managed writer") });
});

test("an interrupted legacy receipt blocks activation until explicitly reconciled", async () => {
  const project = fixture();
  const { dir, runner, commonDir } = project;
  const state = join(commonDir, "spec-board");
  const result = await legacyEffect(dir, runner, async () => {
    const name = readdirSync(state).find(file => file.startsWith("workspace.legacy-"));
    if (!name) throw Error("receipt missing");
    const path = join(state, name);
    writeFileSync(path, "replacement");
    utimesSync(path, 0, 0);
  });
  expect(!result.ok && result.reason).toContain("changed");
  const [receipt] = readdirSync(state);
  if (!receipt) throw Error("replacement lost");
  const path = join(state, receipt);
  expect(await activation(project)).toMatchObject({ ok: false, reason: expect.stringContaining(receipt) });
  expect((await legacyEffect(dir, runner, async () => "unrelated")).ok).toBeTrue();
  expect(readFileSync(path, "utf8")).toBe("replacement");
  expect(removeIfUnchanged(path, "replacement")).toBeTrue();
  await expect(legacyEffect(dir, runner, async () => { throw Error("cancelled"); })).rejects.toThrow("cancelled");
  expect((await activation(project)).ok).toBeTrue();
});

test("all legacy effects refuse a mixed floor before dispatch", async () => {
  const { dir, runner } = fixture();
  const installations = ["codex", "claude"].map((runtime) => ({
    source: { runtime, key: "home" }, root: "/" + runtime, revision: "sha256:" + "a".repeat(64),
  }));
  tree.write(".git/spec-board/writer-floor.json", JSON.stringify({ schema: 1, contract: 1, installations }));
  for (const command of effects) {
    await expect(dispatchLegacy(dir, command.split(" "), runner, async () => "unexpected", { refusal: "none" })).rejects.toThrow("managed writer");
  }
  for (const name of ["board", "list"]) expect(await dispatchLegacy(dir, [name], runner, async () => "read", { refusal: "none" })).toBe("read");
  expect(await dispatchLegacy(dir, ["page", "c90", "--json"], runner, async () => "read", { refusal: "none" })).toBe("read");
});

test("file-only work outside a Git repository remains available", async () => {
  const { dir } = fixture();
  for (const args of [["context", "resume", "test"], ["phase", "tick"], ["launch", "prep"]]) {
    expect(await dispatchLegacy(dir, args, notARepoRunner, async () => "local", { refusal: "none" })).toBe("local");
  }
});

test("a broken repository or symlinked claim directory never looks like a standalone folder", async () => {
  const { dir, runner } = fixture();
  tree.write(".git/config", "");
  await expect(dispatchLegacy(dir, ["context"], notARepoRunner, async () => "unexpected", { refusal: "none" })).rejects.toThrow();
  tree.write(".git/spec-board/other/empty", "");
  symlinkSync("other", join(dir, ".git/spec-board/claims"));
  await expect(dispatchLegacy(dir, ["crew", "tick"], runner, async () => "unexpected", { refusal: "none" })).rejects.toThrow();
});

test("detached maintenance checks current protection even if scheduling succeeded", async () => {
  const { dir, runner } = fixture();
  const args = ["trees", "prune", "--auto"];
  expect(await dispatchLegacy(dir, args, runner, async () => "started", { refusal: "none" })).toBe("started");
  tree.write(".git/spec-board/writer-floor.json", "malformed");
  await expect(dispatchLegacy(dir, [...args, "--wait"], runner, async () => "removed", { refusal: "none" })).rejects.toThrow("managed writer");
});

test("a detached page rechecks every answer, including after a qualified claim arrives", async () => {
  const { dir, runner } = fixture();
  const send = () => legacyEffect(dir, runner, async () => "recorded");
  await dispatchLegacy(dir, ["crew", "tick"], runner, async () => {
    expect(await send()).toEqual({ ok: true, value: "recorded" });
    return "tick";
  }, { refusal: "none" });
  expect((await send()).ok).toBe(true);
  tree.write(".git/spec-board/claims/alpha#1.json", JSON.stringify(claimDocument().record));
  expect((await send()).ok).toBe(false);
});
