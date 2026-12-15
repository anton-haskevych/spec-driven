import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { buildRuntimeBoard } from "../board/runtime-board";
import { boardCommand } from "../commands/board";
import { gitAt } from "../core/git";
import { validateRecordDoc } from "../plan/kinds";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runCodexObservation, type CodexObservationDeps } from "../runtime/codex/observe";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { sessionDoc } from "./record-factories";
import { claimDocument } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { contextPack } from "../commands/context";
import { phaseCommand } from "../commands/phase";
import { sessionCommand, SESSION_USAGE } from "../commands/session";
import { claudeSessionRef, sessionDocPath, type SessionDoc } from "../sessions/session-doc";
import { contextDeps } from "./context-fixture";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { pairedSessionChecks } from "./paired-session-remote";
import { phaseDoc, task } from "./record-factories";
import { prepareRoundTrip } from "./session-handoff";

const NOW = new Date("2026-11-13T10:00:00+00:00");
const REAL_GIT_MS = 30_000;
const TRACKING = "refs/spec-board-remote/record";

describe("fresh joined handoffs in both directions", () => {
  const repos: TestRepo[] = [];
  const trips: ReturnType<typeof prepareRoundTrip>[] = [];
  beforeAll(() => {
    for (const first of ["claude", "codex"] as const) {
      const repo = repoWithOrigin("spec-session-handoff-");
      repos.push(repo);
      trips.push(prepareRoundTrip(repo, isolatedRunner, first));
    }
  }, REAL_GIT_MS);
  afterAll(() => { for (const repo of repos) repo.cleanup(); });
  test("fresh processes carry the note and plan through a lost reply, then clear registration and claim", async () => {
    const results = await Promise.allSettled(trips.map(run => run()));
    for (const result of results) if (result.status === "rejected") throw result.reason;
  }, 550_000);
});

describe("paired session attribution and current plan receipts", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("spec-paired-session-", [phaseDoc()]); });
  afterAll(() => repo.cleanup());
  test("same-ID callers see each plan edit once and only update or end their own current session",
    () => pairedSessionChecks(repo, isolatedRunner), 150_000);
});

describe("session register (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const deps = (id: string | undefined) => ({ runner: isolatedRunner, env: id ? { CLAUDE_CODE_SESSION_ID: id } : {}, now: () => NOW });
  const run = (id: string | undefined, ...args: string[]) => Promise.resolve(sessionCommand(tree.dir, args, deps(id)));
  const sessionPaths = (): string[] => {
    repo.git("fetch", "-q", "origin", `+refs/spec-board/record:${TRACKING}`);
    return repo.git("ls-tree", "-r", "--name-only", TRACKING).split("\n");
  };
  const doc = (id: string): SessionDoc => {
    repo.git("fetch", "-q", "origin", `+refs/spec-board/record:${TRACKING}`);
    return JSON.parse(repo.git("show", `${TRACKING}:${sessionDocPath(claudeSessionRef({ CLAUDE_CODE_SESSION_ID: id })!)}`)) as SessionDoc;
  };

  beforeAll(() => {
    repo = joinedRepo("spec-session-");
    tree = repo.clone("pr-a");
  });
  afterAll(() => repo.cleanup());

  test("a review session registers its mode, spec and title", async () => {
    expect(await run("s1", "register", "review", "alpha", "--title", "review alpha")).toBe("session: review alpha registered (s1 in pr-a)");
    expect(doc("s1")).toMatchObject({ mode: "review", spec: "alpha", title: "review alpha", tree: "pr-a", who: "spec-tests" });
  }, REAL_GIT_MS);

  test("a later write by that session keeps the registration", async () => {
    await phaseCommand(tree.dir, ["park", "alpha", "3", "Ship?"], undefined, deps("s1"));
    expect(doc("s1")).toMatchObject({ mode: "review", spec: "alpha", title: "review alpha" });
  }, REAL_GIT_MS);

  test("registering again changes the mode: prep hands on to create", async () => {
    await run("s2", "register", "prep", "alpha");
    expect(await run("s2", "register", "create", "alpha")).toStartWith("session: create alpha registered");
    expect(doc("s2").mode).toBe("create");
  }, REAL_GIT_MS);

  test("ending a session removes its document, once", async () => {
    await run("s3", "register", "review", "alpha");
    expect(sessionPaths()).toContain(sessionDocPath(claudeSessionRef({ CLAUDE_CODE_SESSION_ID: "s3" })!));
    expect(await run("s3", "end")).toBe("session: s3 ended; its document is removed");
    expect(sessionPaths()).not.toContain(sessionDocPath(claudeSessionRef({ CLAUDE_CODE_SESSION_ID: "s3" })!));
    expect(await run("s3", "end")).toBe("session: s3 has no document to remove");
  }, REAL_GIT_MS);

  test("usage, bad mode, no session id and a spec name that isn't one are refused", async () => {
    expect(await run("s1", "register", "review")).toBe(`usage: ${SESSION_USAGE}`);
    expect(await run("s1", "register", "dream", "alpha")).toBe(`usage: ${SESSION_USAGE}`);
    expect(await run(undefined, "register", "review", "alpha")).toBe("session: nothing registered; this session has no id");
    expect(await run(undefined, "end")).toBe("session: nothing to end; this session has no id");
    expect(await run("s1", "register", "review", "../x")).toBe(`usage: ${SESSION_USAGE}`);
  }, REAL_GIT_MS);
});

describe("session register where the board is off (real git)", () => {
  test("says so in one line and writes nothing", async () => {
    const repo = repoWithOrigin("spec-session-off-");
    try {
      repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: off\n---\n");
      repo.commitAll("Opt out of the shared record");
      repo.git("push", "origin", "main");
      const line = await sessionCommand(repo.dir, ["register", "review", "alpha"], { runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "s1" }, now: () => NOW });
      expect(line).toStartWith("session: nothing registered. The board is off here");
    } finally {
      repo.cleanup();
    }
  }, REAL_GIT_MS);
});

describe("the pack lists the other sessions on its spec (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const as = (id: string) => ({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: id }, now: () => NOW });
  const packFor = (env: Record<string, string>) => contextPack(tree.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner: isolatedRunner, now: () => NOW, env }));

  beforeAll(async () => {
    repo = joinedRepo("spec-session-pack-");
    tree = repo.clone("pr-a");
    await sessionCommand(tree.dir, ["register", "review", "alpha"], as("rev"));
    await phaseCommand(tree.dir, ["park", "alpha", "3", "Ship?"], undefined, as("exe"));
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
    const path = ".git/spec-board/claims/alpha#3.json";
    const data = JSON.stringify(claimDocument({ workspace: cwd, phase: "3", ref: ref("offline") }).record);
    repo.write(path, data);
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
    expect(board.footer.sessions).toContain("codex/offline");
    expect(board.footer.sessions).toContain("codex/missing-daemon");
    expect(board.footer.sessions).not.toMatch(/codex\/(elsewhere|old|configured-local-daemon)/);
    expect(board.footer.sessions).toContain("alternate Claude home");
    expect(readFileSync(join(cwd, path), "utf8")).toBe(data);
    expect(refs()).toBe(before);
    expect(repo.git("status", "--porcelain")).toBe("");
  }, 20_000);

  test("Claude board never reinterprets qualified claim aliases or contacts a missing service", async () => {
    const path = ".git/spec-board/claims/alpha#3.json";
    const data = JSON.stringify({ ...claimDocument({ workspace: cwd, phase: "3", ref: ref("offline") }).record, sessionId: "same" });
    repo.write(path, data);
    const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
    const before = refs();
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
    expect(board.footer.sessions).toContain("codex/offline");
    expect(board.footer.sessions).toContain("codex/missing-daemon");
    expect(board.footer.sessions).not.toContain("codex/elsewhere");
    expect(readFileSync(join(cwd, path), "utf8")).toBe(data);
    expect(refs()).toBe(before);
  }, 20_000);
});

describe("native PR status sync", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("native-sync-", [
    phaseDoc({ gate: "design", tasks: [task({ text: "Gate: confirm design", gate: true })] }),
  ]); });
  afterAll(() => repo?.cleanup());
  test("only an approved linked observation updates the PR, retaining the hold, gate and registration", async () => {
    const { nativePrSync } = await import("./native-pr-sync-remote");
    await nativePrSync(repo, isolatedRunner);
  }, 210_000);
});

describe("private paired PR observations", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("spec-paired-pr-", [phaseDoc()]); });
  afterAll(() => repo.cleanup());
  test("registered callers publish only the exact approved PR changes and leave held work intact", async () => {
    const { pairedPrSyncChecks } = await import("./paired-pr-sync-remote");
    await pairedPrSyncChecks(repo, isolatedRunner);
  }, 150_000);
});
