import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { cardCommand } from "../commands/card";
import { phaseCommand } from "../commands/phase";
import { recordCommand, systemRecordDeps } from "../commands/record";
import { sessionCommand } from "../commands/session";
import { gitAt } from "../core/git";
import { systemGitSeams } from "../core/git-seams";
import { readLocalPlans, readPlansAt } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { activateWriter, rollbackWriter, verifyWriter, type WriterTransitionContext } from "../runtime/writer-contract";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath, claudeSessionRef, type SessionDoc } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo, recordPhase } from "./joined-repo";
import { runtimeSession } from "./runtime-claim-factories";

const NOW = new Date("2026-11-13T10:00:00+00:00");
const REAL_GIT_MS = 30_000;
const TRACKING = "refs/spec-board-remote/record";

describe("every phase write stamps its session (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const as = (id: string | undefined) => ({ runner: isolatedRunner, env: id ? { CLAUDE_CODE_SESSION_ID: id } : {}, now: () => NOW });
  const phase = (id: string | undefined, ...args: string[]) => Promise.resolve(phaseCommand(tree.dir, args, undefined, as(id)));
  const sessionPaths = () => {
    repo.git("fetch", "-q", "origin", `+refs/spec-board/record:${TRACKING}`);
    return repo.git("ls-tree", "-r", "--name-only", TRACKING).split("\n").filter((path) => path.startsWith("sessions/"));
  };
  const stamped = (id: string) => JSON.parse(repo.git("show", `${TRACKING}:${sessionDocPath(claudeSessionRef({ CLAUDE_CODE_SESSION_ID: id })!)}`)) as SessionDoc;

  beforeAll(() => {
    repo = joinedRepo("spec-stamp-");
    tree = repo.clone("pr-a");
    tree.git("checkout", "-q", "-b", "feat/alpha-pr-a");
  });
  afterAll(() => repo.cleanup());

  test("a park leaves the session's document: who, where, mode, time and what the tree holds", async () => {
    await phase("s1", "park", "alpha", "3", "Ship today?");
    expect(sessionPaths()).toHaveLength(1);
    expect(stamped("s1")).toMatchObject({ who: "spec-tests", tree: "pr-a", branch: "feat/alpha-pr-a", mode: "execute", lastWriteAt: "2026-11-13T10:00:00+00:00", ahead: 0, edited: 0 });
  }, REAL_GIT_MS);

  test("a second session on the machine gets its own document", async () => {
    tree.write("scratch.txt", "x");
    await phase("s2", "park", "alpha", "2", "Which copy?");
    expect(sessionPaths()).toHaveLength(2);
    expect(stamped("s2").edited).toBe(1);
    expect(stamped("s1").edited).toBe(0);
  }, REAL_GIT_MS);

  test("a session with no id writes the change and no document", async () => {
    await phase(undefined, "unpark", "alpha", "3", "yes");
    expect(sessionPaths()).toHaveLength(2);
  }, REAL_GIT_MS);

  test("a card added directly, never queued, stamps too", async () => {
    const quote = ["--quote", "Please add it", "--app", "imessage", "--at", "2026-11-11", "--ref", "msg 1"];
    expect(await cardCommand(tree.dir, ["add", "A new card", ...quote], as("s3"))).toMatch(/^card: c\d+ added/);
    expect(sessionPaths()).toHaveLength(3);
    expect(stamped("s3").mode).toBe("execute");
  }, REAL_GIT_MS);
});

describe("qualified sessions sharing one board (real git)", () => {
  let repo: TestRepo;
  let other: WorkingCopy;
  const claude = legacyClaudeRef("same");
  const codex: SessionRef = { source: { runtime: "codex", key: "local" }, id: claude.id };
  const sources = [claude.source, codex.source];
  const now = () => new Date("2026-12-11T12:00:00Z");
  const writer = (own: SessionRef) => ({
    runner: isolatedRunner, now, memoryDir: repo.root,
    env: own.source.runtime === "codex" ? { CODEX_THREAD_ID: own.id } : {},
    boardSession: {
      own, sources, verifyLease: () => ({ ok: true, value: true } as const),
      ...(own.source.runtime === "claude" && { readClaudeInitiator: () => ({ ok: true, value: { binding: claude } } as const) }),
    },
  });

  function pickup(tree: WorkingCopy, reader: SessionRef, peer: SessionRef) {
    const plans = readPlansAt(tree.dir, writer(reader), now());
    if (plans.record.kind !== "read" || !plans.record.live) throw Error("expected fresh record from origin");
    return { plan: plans.joined("alpha"), peer: plans.record.view.doc(sessionDocPath(peer)) };
  }

  beforeAll(() => {
    repo = joinedRepo("spec-qualified-session-");
    other = repo.clone("second");
  });
  afterAll(() => repo.cleanup());

  test("two hosts with equal native IDs keep independent registrations, stamps and end", async () => {
    const review = sessionCommand(repo.dir, ["register", "review", "alpha"], writer(claude));
    const execute = sessionCommand(other.dir, ["register", "execute", "alpha"], writer(codex));
    expect(await review).toContain("review alpha registered");
    expect(await execute).toContain("execute alpha registered");
    expect(await phaseCommand(other.dir, ["set", "alpha", "2", "--title", "Changed"], undefined, writer(codex))).toContain("plan v2");
    const fromCodex = pickup(repo, claude, codex);
    expect(fromCodex.peer).toMatchObject({ ref: codex, tree: "second", mode: "execute", planVersion: 2 });
    expect(fromCodex.plan?.phases[0]?.title).toBe("Changed");
    expect(pickup(other, codex, claude).peer).toMatchObject({ ref: claude, mode: "review", planVersion: 1 });
    const edit = await phaseCommand(repo.dir, ["set", "alpha", "3", "--title", "Reviewed"], undefined, writer(claude));
    expect(edit).toStartWith("set: phase 3");
    const fromClaude = pickup(other, codex, claude);
    expect(fromClaude.peer).toMatchObject({ ref: claude, mode: "review", planVersion: 3 });
    expect(fromClaude.plan?.phases[1]?.title).toBe("Reviewed");
    const park = await phaseCommand(other.dir, ["park", "alpha", "3", "Ship?"], undefined, writer(codex));
    expect(park).toStartWith("Plan changed since this session loaded it (v2 → v3)");
    expect(park).toContain("question: q1 open");
    expect(pickup(repo, claude, codex).plan?.questions?.[0]?.question).toBe("Ship?");
    expect(await sessionCommand(other.dir, ["end"], writer(codex))).toContain("removed");
    expect(await sessionCommand(other.dir, ["end"], writer(codex))).toContain("no document");
    expect(pickup(repo, claude, codex).peer).toBeUndefined();
    expect(pickup(other, codex, claude).peer).toEqual(fromClaude.peer);
  }, REAL_GIT_MS);

  test("only an admitted peer replays an offline tick under the original actor", async () => {
    repo.git("checkout", "-q", "-b", "feat/work");
    repo.commitAll("work");
    repo.git("remote", "set-url", "origin", join(repo.root, "offline.git"));
    const tick = ["tick", "alpha", "2", "2.3"];
    expect(await phaseCommand(repo.dir, tick, undefined, writer(codex))).toContain("1 change not shared yet");
    const actor = { ref: codex, host: hostname() };
    const pending = readLocalPlans(repo.dir, writer(claude), now());
    expect(pending.joined("alpha")?.phases[0]?.tasks[0]?.doneBySession).toEqual(actor);
    repo.git("remote", "set-url", "origin", repo.origin);
    const legacy = { ...systemRecordDeps(), runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: claude.id }, now };
    expect(await recordCommand(repo.dir, ["sync"], legacy)).toContain("1 change not shared yet");
    expect(recordPhase(repo, "2").tasks[0]?.done).toBe(false);
    expect(await recordCommand(repo.dir, ["sync"], { ...legacy, ...writer(claude) })).toContain("sent 1");
    expect(recordPhase(repo, "2").tasks[0]?.doneBySession).toEqual(actor);
    expect(await phaseCommand(repo.dir, tick, undefined, writer(claude))).toContain("refused");
    expect(await phaseCommand(repo.dir, tick, undefined, writer(codex))).toContain("already done");
  }, REAL_GIT_MS);

  test("a new writer generation after preparing a registration stops its push", async () => {
    const projectDir = realpathSync(other.dir);
    const candidate = inspectCandidate(join(import.meta.dir, "../../../.."));
    if (!candidate.ok) throw Error(candidate.reason);
    const installations = sources.map((source) => ({ source, candidate: candidate.value }));
    const snapshot: SessionSnapshot = {
      sessions: [runtimeSession(codex, { cwd: projectDir })],
      coverage: sources.map((source) => ({ source, state: "complete" })),
    };
    const tip = () => other.git("ls-remote", "--refs", "origin", RECORD_REF);
    const before = tip();
    const result = await withWorkspaceLease(projectDir, isolatedRunner, async (verifyLease) => {
      const ctx: WriterTransitionContext = {
        projectDir, runner: isolatedRunner, own: codex, verifyLease, installations, inspectCandidate,
        refreshSessions: async () => ({ ok: true, value: snapshot }),
      };
      const first = await activateWriter(ctx, snapshot, true);
      if (!first.ok) throw Error(first.reason);
      const ports = systemGitSeams.recordPorts(gitAt(projectDir, isolatedRunner));
      if (!ports) throw Error("missing record port");
      const commit = ports.port.commit;
      let replacement: string | undefined;
      ports.port.commit = (...args) => {
        const prepared = commit(...args);
        expect(prepared.ok).toBeTrue();
        const floor = join(projectDir, ".git/spec-board/writer-floor.json");
        replacement = crypto.randomUUID();
        writeFileSync(floor, readFileSync(floor, "utf8").replace(first.value, replacement));
        expect(verifyWriter(ctx, replacement).ok).toBeTrue();
        return prepared;
      };
      const seams = { recordPorts: () => ports };
      const boardSession = { own: codex, sources, verifyLease: () => verifyWriter(ctx, first.value) };
      const late = await sessionCommand(projectDir, ["register", "execute", "alpha"], { ...writer(codex), boardSession, seams });
      expect(late).toContain("writer contract missing or changed");
      if (!replacement) throw Error("registration never reached commit");
      expect(replacement).not.toBe(first.value);
      return rollbackWriter(ctx, snapshot, replacement);
    });
    expect(result.ok).toBeTrue();
    expect(tip()).toBe(before);
  }, REAL_GIT_MS);
});
