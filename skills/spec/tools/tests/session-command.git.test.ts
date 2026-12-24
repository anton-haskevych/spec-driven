import { mkdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { buildRuntimeBoard } from "../board/runtime-board";
import { boardCommand } from "../commands/board";
import { gitAt } from "../core/git";
import { claimRef } from "../claims/remote-payload";
import { validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runCodexObservation, type CodexObservationDeps } from "../runtime/codex/observe";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { sessionDoc } from "./record-factories";
import { heldInHub, pushClaim } from "./claims-in-hub";
import { claim as claimOf } from "./factories";
import { cannedGh } from "./stub-runner";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { contextPack } from "../commands/context";
import { phaseCommand } from "../commands/phase";
import { sessionCommand } from "../commands/session";
import { sessionDocPath, type SessionDoc } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { contextDeps } from "./context-fixture";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { roundFor } from "./after-round";
import { phaseDeps } from "./command-deps";

const NOW = new Date("2026-11-13T10:00:00+00:00");
const REAL_GIT_MS = 30_000;

describe("session register (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const deps = (id: string | undefined) => phaseDeps({ runner: isolatedRunner, env: id ? { CLAUDE_CODE_SESSION_ID: id } : {}, now: () => NOW });
  const run = (id: string | undefined, ...args: string[]) => Promise.resolve(sessionCommand(tree.dir, args, deps(id)));
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const path = (id: string) => sessionDocPath(legacyClaudeRef(id));
  const doc = (id: string): SessionDoc => JSON.parse(origin("show", `${RECORD_REF}:${path(id)}`));

  beforeAll(() => {
    repo = joinedRepo("spec-session-");
    tree = repo.clone("pr-a");
  });
  afterAll(() => repo.cleanup());

  test("a review session registers its mode, spec and title and a later write keeps them", async () => {
    expect(await run("s1", "register", "review", "alpha", "--title", "review alpha")).toEndWith("session: review alpha registered (s1 in pr-a)");
    expect(doc("s1")).toMatchObject({ mode: "review", spec: "alpha", title: "review alpha", tree: "pr-a", who: "spec-tests" });
    await roundFor(tree.dir, new Date());
    const parked = await phaseCommand(tree.dir, ["park", "alpha", "3", "Ship?"], deps("s1"));
    expect(parked).toContain('open on phase 3 — "Ship?"');
    expect(doc("s1")).toMatchObject({ mode: "review", spec: "alpha", title: "review alpha" });
  }, REAL_GIT_MS);

  test("registering again changes the mode: prep hands on to create", async () => {
    await run("s2", "register", "prep", "alpha");
    expect(await run("s2", "register", "create", "alpha")).toContain("session: create alpha registered");
    expect(doc("s2").mode).toBe("create");
  }, REAL_GIT_MS);
});

describe("session register where the board is off (real git)", () => {
  test("says so in one line and writes nothing", async () => {
    const repo = repoWithOrigin("spec-session-off-");
    try {
      repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: off\n---\n");
      repo.commitAll("Opt out of the shared record");
      repo.git("push", "origin", "main");
      const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
      const before = refs();
      const line = await sessionCommand(repo.dir, ["register", "review", "alpha"], { runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "s1" }, now: () => NOW });
      expect(line).toContain("session: nothing registered. The board is off here");
      expect(refs()).toBe(before);
      expect(repo.git("status", "--porcelain")).toBe("");
    } finally {
      repo.cleanup();
    }
  }, REAL_GIT_MS);
});

describe("the pack lists the other sessions on its spec (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const as = (id: string) => phaseDeps({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: id }, now: () => new Date() });
  const packFor = (env: Record<string, string>) => contextPack(tree.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner: isolatedRunner, now: () => new Date(), env }));

  beforeAll(async () => {
    repo = joinedRepo("spec-session-pack-");
    tree = repo.clone("pr-a");
    await sessionCommand(tree.dir, ["register", "review", "alpha"], as("rev"));
    await roundFor(tree.dir, new Date());
    await phaseCommand(tree.dir, ["park", "alpha", "3", "Ship?"], as("exe"));
  }, REAL_GIT_MS);
  afterAll(() => repo.cleanup());

  test("a session sees the other one, with its mode, and not itself", async () => {
    const pack = await packFor({ CLAUDE_CODE_SESSION_ID: "exe" });
    expect(pack).toContain("Session: review by spec-tests on ");
    expect(pack).toContain("a review can change this spec's plan");
    expect(pack.match(/^Session: /gm)).toHaveLength(1);
  }, REAL_GIT_MS);

  test("the review sees the execute session", async () => {
    const pack = await packFor({ CLAUDE_CODE_SESSION_ID: "rev" });
    expect(pack).toContain("Session: execute by spec-tests on ");
    expect(pack.match(/^Session: /gm)).toHaveLength(1);
  }, REAL_GIT_MS);
});

describe("entry session identities on a joined Git record", () => {
  const now = "2026-12-11T12:00:00Z";
  const local = "configured-local-daemon";
  const ref = (key: string) => ({ source: { runtime: "codex", key }, id: "same" } as const);
  let repo: TestRepo;
  let cwd: string;
  let deps: CodexObservationDeps;
  // Of a Codex session that no service lists.
  const offline = () => claimOf({ spec: "alpha", phase: "3", sessionId: "codex-0190aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee", workspace: cwd });
  beforeEach(() => void pushClaim(gitAt(repo.dir, isolatedRunner), { claim: offline(), holder: { user: "spec-tests", host: hostname() } }, { kind: "absent" }));
  afterEach(() => void repo.git("--git-dir", repo.origin, "update-ref", "-d", claimRef("alpha", "3")));

  beforeAll(async () => {
    repo = joinedRepo("observed-identity-");
    cwd = realpathSync(repo.dir);
    const home = join(repo.root, "other-home");
    mkdirSync(join(home, "sessions"), { recursive: true });
    deps = {
      runner: isolatedRunner, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]),
      assets: { root: repo.root, version: "test", revision: "verified" },
      env: { CODEX_THREAD_ID: "same", CLAUDE_CONFIG_DIR: home }, now: () => now,
      observe: fixtureObserver({ same: nativeThread("same", cwd) }, []),
      buildRuntimeBoard,
    };
    await register();
  }, REAL_GIT_MS);
  afterAll(() => repo.cleanup());

  async function read(...command: string[]) {
    const result = await runCodexObservation({ cwd, revision: "verified", command }, deps);
    if (!result.ok) throw new Error(result.reason);
    return result.value;
  }

  async function register() {
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw new Error("no origin");
    const docs = [
      { host: "remote-b", who: "Casey", ref: ref(local) },
      { host: "remote-a", who: "Robin", ref: ref("elsewhere") },
      { host: hostname(), who: "Taylor", ref: ref("missing-daemon") },
      { host: hostname(), who: "History", ref: ref("old"), lastWriteAt: "2026-12-01T12:00:00Z" },
    ].map((entry) => sessionDoc({ spec: "alpha", lastWriteAt: now, ...entry }));
    const record = await writeRecord(port, () => ({
      message: "register sessions", ops: docs.map((doc) => ({ op: "create", path: sessionDocPath(doc.ref), doc })),
    }), { validate: validateRecordDoc });
    expect(record.kind).toBe("landed");
  }

  test("remote namesakes remain visible, only recent local registrations participate and a disconnected claimant stays protected", async () => {
    const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
    const before = refs();
    const context = await read("context", "alpha", "3");
    for (const who of ["Robin", "Taylor", "Casey"]) expect(context).toContain(`Session: execute by ${who} on`);
    expect(context).not.toContain("History");
    expect(context).toContain("Claim: alpha#3 · unknown");
    expect(context).toContain("codex sessions unavailable: missing-daemon");
    expect(context).toContain("claude sessions unavailable:");
    const { board } = JSON.parse(await read("board", "--json"));
    expect(board.lanes.inFlight).toContainEqual(expect.objectContaining({ spec: "alpha", phase: "3", session: { status: "unknown" } }));
    expect(board.footer.sessions).toContain("codex/missing-daemon");
    expect(board.footer.sessions).not.toMatch(/codex\/(elsewhere|old|configured-local-daemon)/);
    expect(board.footer.sessions).toContain("alternate Claude home");
    expect(heldInHub(gitAt(repo.dir, isolatedRunner)).map(({ phase }) => phase)).toEqual(["3"]);
    expect(refs()).toBe(before);
    expect(repo.git("status", "--porcelain")).toBe("");
  }, 20_000);

  test("the board in Claude shows a Codex claim as unknown, and contacts no missing service", async () => {
    const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
    const before = refs();
    await roundFor(cwd, new Date(now));
    const result = await boardCommand(cwd, ["--who", "me", "--json"], {
      runner: { run(argv, opts) {
        if (argv[0] === "codex" || argv.includes("commit-tree") || argv.includes("push")) throw new Error("unexpected side effect");
        return isolatedRunner.run(argv, opts);
      } },
      asyncRunner: deps.asyncRunner, now: new Date(now), env: { CLAUDE_CODE_SESSION_ID: "same" },
      claudeHome: join(repo.root, "other-home"),
    });
    const { board } = JSON.parse(result);
    expect(board.lanes.inFlight).toContainEqual(expect.objectContaining({ spec: "alpha", phase: "3", session: { status: "unknown" } }));
    expect(board.footer.sessions).toContain("codex/missing-daemon");
    expect(board.footer.sessions).not.toContain("codex/elsewhere");
    expect(heldInHub(gitAt(repo.dir, isolatedRunner)).map(({ phase }) => phase)).toEqual(["3"]);
    expect(refs()).toBe(before);
  }, 20_000);
});

