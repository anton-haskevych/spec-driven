import { dispatchLegacy } from "../runtime/legacy-writer";
import { duringReservation } from "./crew-pickup-hold";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { checkInitialPublication } from "./claim-startup";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { newRunFile, withLaunched } from "../crew/run-state";
import { pushClaim } from "../claims/remote";
import { claimCommand, type ClaimDeps } from "../commands/claim";
import { placesInFiles } from "../commands/claim-files";
import { noCodex, crewDepsOn } from "./crew-fake-deps";
import { admitBackground } from "../crew/background-admission";
import { claimStateOf } from "../crew/claim-state";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { reservationOf } from "../crew/reservations-document";
import { env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { gitAt } from "../core/git";
import type { RunOptions } from "../core/run";
import { writeReleased } from "../crew/launch-released";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { NOW } from "./board-factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { createTree, type Tree } from "./tree";

describe("claim command (real git)", () => {
  let repo: TestRepo;
  let claude: Tree;
  let main: string;
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const deps = (sessionId?: string): ClaimDeps => ({
    runner,
    asyncRunner: isolatedAsyncRunner,
    claudeHome: claude.root,
    now: NOW,
    host: "laptop",
    env: sessionId ? { CLAUDE_CODE_SESSION_ID: sessionId } : {},
  });
  const originClaims = () => repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(refname) %(contents:subject) %(objectname)", "refs/spec-claims");
  const liveSession = (sessionId: string, name: string) =>
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId, cwd: main, procStart: "start", status: "busy", name, updatedAt: NOW.getTime() }));

  beforeAll(() => {
    repo = repoWithOrigin("spec-claim-command-");
    main = realpathSync(repo.dir);
    repo.write("docs/specs/a/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1 — One → `phases/phase-1-one.md`\n- [ ] Phase 2 — Two → `phases/phase-2-two.md`\n");
    repo.write("docs/specs/a/phases/phase-1-one.md", "---\nneeds: []\n---\n- [ ] item\n");
    repo.write("docs/specs/a/phases/phase-2-two.md", "---\nneeds: []\n---\n- [ ] first\n- [ ] second\n");
    repo.write("docs/specs/lane/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/lane/progress.md", "- [ ] Phase 1 — One → `phases/phase-1-one.md`\n");
    repo.write("docs/specs/lane/phases/phase-1-one.md", "---\nneeds: []\npr: A\n---\n- [ ] item\n");
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");
    const busy = repo.addWorktree("busy", "feat/busy");
    busy.write("docs/specs/a/phases/phase-2-two.md", "---\nneeds: []\n---\n- [x] first\n- [ ] second\n");
    busy.commitAll("tick phase 2 item");
  });

  afterEach(() => {
    rmSync(join(main, ".git", "spec-board", "claims"), { recursive: true, force: true });
    for (const ref of repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(refname)", "refs/spec-claims").split("\n").filter(Boolean)) {
      repo.git("--git-dir", repo.origin, "update-ref", "-d", ref);
    }
    claude?.cleanup();
  });
  afterAll(() => repo.cleanup());

  test("a babysitter that released its PR claim is told apart from one that never took it", async () => {
    claude = createTree("spec-claim-claude-");
    const tree = repo.addWorktree("sitter", "feat/lane-pr-a");
    const common = join(main, ".git");
    const id = "abcdef12", session = id + "-1234-4567-8912-123456789abc";
    const crew = crewDepsOn(runner, { env, machine: { host: "laptop", automatic: true, directory: () => join(common, "machine") } });
    const store = unwrap(runFileStore(main, runner));
    store.write(newRunFile({ runner: "spec-tests", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
    const attempt = unwrap(await admitBackground(store, crew, store.read()!, { kind: "babysit", spec: "lane", id: "A" }));
    const cwd = realpathSync(tree.dir);
    expect(await attempt.bind(cwd, { branch: "feat/lane-pr-a", head: tree.git("rev-parse", "HEAD"), hold: false })).toMatchObject({ ok: true });
    expect(await attempt.receipt(id)).toBeTrue();
    const state = () => claimStateOf(readReservations(common)!.find(row => reservationOf(row).target.kind === "babysit")!);
    const claim = (action: string, who = session) => claimCommand(tree.dir, [action, "lane", "pr-A"], { ...deps(who), places: placesInFiles(cwd, crew) });
    expect(state()).toBe("none");
    expect(await claim("take", "someone-else")).toContain("claim: took");
    await claim("release", "someone-else");
    expect(state(), "another session's claim says nothing about this worker").toBe("none");
    expect(await claim("take")).toContain("claim: took");
    expect(state()).toBe("held");
    expect(await claim("release")).toContain("released");
    expect(state()).toBe("released");
    rmSync(join(common, "spec-board", "crew"), { recursive: true });
    repo.git("worktree", "remove", "--force", tree.dir);
  });

  test("taking a claim in a tree pushes its branch so it exists on origin", async () => {
    claude = createTree("spec-claim-claude-");
    const tree = repo.addWorktree("fresh", "feat/fresh");
    tree.write("src/work.ts", "work\n");
    tree.commitAll("work");
    const actor = deps("s9");
    actor.places = placesInFiles(realpathSync(tree.dir), crewDepsOn(runner, { env: actor.env, machine: {
      host: "laptop", automatic: true, directory: () => join(main, ".git", "machine"),
    } }));
    const reservations = () => readReservations(join(main, ".git"));
    const finish = await duringReservation(join(main, ".git"), runner);
    let entries = 0;
    const taking = dispatchLegacy(tree.dir, ["claim", "take", "a", "1"], runner, () => {
      entries++;
      return claimCommand(tree.dir, ["take", "a", "1"], actor);
    }, { refusal: "none" });
    expect(entries).toBe(0);
    await finish();
    expect(await taking).toBe("claim: took a phase 1");
    expect(entries).toBe(1);
    expect(reservations()).toMatchObject([{ session: { id: "s9" } }]);
    expect(await claimCommand(tree.dir, ["take", "a", "1"], actor)).toContain("already yours");
    expect(await claimCommand(repo.dir, ["release", "a"], actor)).toContain("original checkout");
    expect(reservations()).toHaveLength(1);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/feat/fresh")).toBe(tree.git("rev-parse", "HEAD"));
    expect(await dispatchLegacy(tree.dir, ["claim", "release", "a"], runner,
      () => claimCommand(tree.dir, ["release", "a"], actor), { refusal: "none" })).toContain("released");
    expect(reservations()).toEqual([]);
    await checkInitialPublication(repo, tree, deps("s9"));
    repo.git("worktree", "remove", "--force", tree.dir);
  }, 15_000);

  test("spec.ts refuses a worker whose crew launch was closed", () => {
    claude = createTree("spec-claim-claude-");
    writeReleased(join(main, ".git"), { schemaVersion: 1, launchKey: "closed", target: { kind: "execute", spec: "a", id: "1" }, run: "run.md",
      cwd: main, source: CLAUDE_CODE_SOURCE, session: "abcdef12-worker", at: "2026-12-21T14:10:00-08:00" });
    const taken = Bun.spawnSync([process.execPath, join(import.meta.dir, "../spec.ts"), "claim", "take", "a", "1"], { cwd: main, stdin: "ignore",
      env: { PATH: process.env.PATH, HOME: claude.root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", CLAUDE_CODE_SESSION_ID: "abcdef12-worker" } });
    expect(taken.stdout.toString()).toContain("launch on a execute 1 was closed");
    expect(existsSync(join(main, ".git/spec-board/claims"))).toBeFalse();
    rmSync(join(main, ".git/spec-board/crew"), { recursive: true });
  }, 15_000);

  test("takes a free phase, then answers the same session that it already holds it", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"))).toBe("claim: took a phase 1");
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"))).toBe("claim: a phase 1 is already yours");
    expect(await claimCommand(repo.dir, ["list"], deps("s1"))).toBe(`a#1  live  a execute 1  ${main}`);
  });

  test("refuses a phase a live session holds, naming the holder and worktree", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s2"))).toBe(`claim refused: a phase 1 is claimed by a execute 1 in ${main}; say "take it over" to take it anyway`);
  });

  test("never takes over when liveness is unknown", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    rmSync(join(claude.root, "sessions"), { recursive: true });
    for (const extra of [[], ["--take-over"]]) {
      const refused = await claimCommand(repo.dir, ["take", "a", "1", ...extra], deps("s2"));
      expect(refused).toStartWith(`claim refused: a phase 1 is claimed by a execute 1 in ${main}. Cannot tell whether it still works: `);
      expect(refused).not.toContain("take it over");
    }
  });

  test("takes over a Codex worker's claim once its thread is proven finished", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s2", "mine");
    const files = { claim: join(main, ".git/spec-board/claims/a#1.json"), run: join(main, ".git/spec-board/crew/run.md") };
    for (const file of Object.values(files)) mkdirSync(dirname(file), { recursive: true });
    writeFileSync(files.claim, JSON.stringify({ spec: "a", phase: "1", sessionId: "codex-t1", workspace: main, claimedAt: NOW.toISOString() }));
    writeFileSync(files.run, withLaunched(newRunFile({ overseer: "gone", runner: "spec-tests", started: "then", caps: { workers: 1, babysitters: 1 } }),
      [{ id: "codex-t1", title: "a execute 1", at: "2026-10-01T00:00:00Z" }]));
    let shutdown: "verified" | { unread: string } = { unread: "a command is still running" };
    const taker = deps("s2");
    const crew = crewDepsOn(runner, { env: taker.env, machine: { host: "laptop", automatic: true, directory: () => join(main, ".git", "machine") } });
    taker.places = placesInFiles(main, crew);
    crew.hosts.codex = { ...noCodex, list: async known => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: "finished", shutdown } })) };
    const take = () => claimCommand(repo.dir, ["take", "a", "1"], taker);
    expect(await take()).toContain("a command is still running");
    shutdown = "verified";
    expect(await take()).toContain("claim: took over a phase 1 from session codex-t1 (closed)");
    expect(await claimCommand(repo.dir, ["release", "a"], taker)).toContain("released");
    rmSync(join(main, ".git/spec-board/crew"), { recursive: true });
  }, 15_000);

  test("refuses an unknown phase and a phase in progress in another worktree", async () => {
    claude = createTree("spec-claim-claude-");
    expect(await claimCommand(repo.dir, ["take", "a", "9"], deps("s1"))).toBe("claim refused: phase 9 is not in a");
    expect(await claimCommand(repo.dir, ["take", "a", "2"], deps("s1"))).toBe(`claim refused: phase 2 is in progress in ${realpathSync(join(repo.root, "busy"))}; say "take it over" to take it anyway`);
  });

  test("without a session id: claims nothing, but still refuses a held phase", async () => {
    claude = createTree("spec-claim-claude-");
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps())).toBe("claim: no session id; not claimed");
    liveSession("s1", "a execute 1");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps())).toBe(`claim refused: a phase 1 is claimed by a execute 1 in ${main}; say "take it over" to take it anyway`);
  });

  test("only the owner can release the local claim and its mirrored ref", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    const file = join(main, ".git/spec-board/claims/a#1.json");
    const local = readFileSync(file, "utf8");
    const remote = originClaims();
    expect(remote).toContain(`refs/spec-claims/a/1 {"spec":"a","phase":"1","sessionId":"s1"`);
    liveSession("s2", "other");
    expect(await claimCommand(repo.dir, ["release", "a"], deps("s2"))).toBe("claim: nothing to release for a");
    expect(readFileSync(file, "utf8")).toBe(local);
    expect(originClaims()).toBe(remote);
    const lostReply = { run(argv: readonly string[], options?: RunOptions) {
      const result = runner.run(argv, options);
      return argv.includes(":refs/spec-claims/a/1") ? { code: 1, stdout: "", stderr: "lost reply" } : result;
    } };
    expect(await claimCommand(repo.dir, ["release", "a"], { ...deps("s1"), runner: lostReply })).toContain("claim refused:");
    expect(originClaims()).toBe("");
    expect(readFileSync(file, "utf8")).toBe(local);
    expect(await claimCommand(repo.dir, ["release", "a"], deps("s1"))).toBe("claim: released a phase 1");
    expect(existsSync(file)).toBeFalse();
    expect(originClaims()).toBe("");
    expect(await claimCommand(repo.dir, ["list"], deps("s1"))).toBe("claim: no claims");
  });

  test("a phase claimed from another machine is refused, and the local claim is rolled back", async () => {
    claude = createTree("spec-claim-claude-");
    const desktop = gitAt(repo.clone(`desktop-${Date.now()}`).dir, isolatedRunner);
    const theirs = { spec: "a", phase: "1", sessionId: "t1", sessionName: "a execute 1", workspace: "/Users/taras/crm", claimedAt: NOW.toISOString() };
    pushClaim(desktop, { claim: theirs, holder: { user: "spec-tests", host: "desktop" } }, { kind: "absent" });
    const remote = originClaims();
    expect(remote).toContain('"sessionId":"t1"');
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"))).toBe(
      'claim refused: a phase 1 is claimed by spec-tests@desktop (a execute 1) <1m ago; say "take it over" to take it anyway',
    );
    expect(existsSync(join(main, ".git/spec-board/claims/a#1.json"))).toBeFalse();
    expect(originClaims()).toBe(remote);
    expect(await claimCommand(repo.dir, ["list"], deps("s1"))).toBe("claim: no claims");
  });

  function installClaim(data: Record<string, unknown>, phase = "1") {
    const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const sha = origin("commit-tree", origin("rev-parse", "main^{tree}"), "-m", JSON.stringify({
      spec: "a", phase, sessionId: "s1", claimedAt: NOW.toISOString(), workspace: main,
      holder: { user: "spec-tests", host: "laptop" }, ...data,
    }));
    origin("update-ref", "refs/spec-claims/a/1", sha);
    return sha;
  }

  test("a namesake on another machine owns its ref even after local stale takeover or release", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    const holder = { user: "spec-tests", host: "desktop" };
    installClaim({ holder });
    const before = originClaims();
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"))).toContain("claimed by spec-tests@desktop");
    await claimCommand(repo.dir, ["release", "a"], deps("s1"));
    expect(originClaims()).toBe(before);
    repo.write(".git/spec-board/claims/a#1.json", JSON.stringify({
      spec: "a", phase: "1", sessionId: "s1", claimedAt: NOW.toISOString(), workspace: main,
    }));
    rmSync(join(claude.root, "sessions", `${process.pid}.json`));
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s2"))).toContain("claimed by spec-tests@desktop");
    expect(originClaims()).toBe(before);
  });

  test.each(["s1", "s2"])("a refused take preserves the original local bytes for %s", async (id) => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    const file = ".git/spec-board/claims/a#1.json";
    const original = JSON.stringify({ spec: "a", phase: "1", sessionId: "s1", workspace: main, claimedAt: NOW.toISOString(), keep: 7 }, null, 2);
    repo.write(file, original);
    installClaim({ schemaVersion: 42 });
    expect(await claimCommand(repo.dir, ["take", "a", "1", "--take-over"], deps(id))).toContain("claim refused:");
    expect(readFileSync(join(main, file), "utf8")).toBe(original);
  });

  test("even explicit takeover cannot adopt qualified, malformed or mismatched remote claims", async () => {
    claude = createTree("spec-claim-claude-");
    for (const data of [
      { schemaVersion: 1, ref: { source: { runtime: "codex", key: "local" }, id: "s1" } },
      { schemaVersion: 42 }, { holder: {} }, { phase: "2" },
    ]) {
      const sha = installClaim(data);
      const result = await claimCommand(repo.dir, ["take", "a", "1", "--take-over"], deps("s1"));
      expect(result).toContain("claim refused:");
      expect(result).not.toContain("take it over");
      expect(await claimCommand(repo.dir, ["list"], deps("s1"))).toBe("claim: no claims");
      expect(await claimCommand(repo.dir, ["release", "a"], deps("s1"))).toContain("claim refused:");
      expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/spec-claims/a/1")).toBe(sha);
    }
  }, 20_000);

  test("taking over a closed same-machine claim replaces its ref on origin too", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    rmSync(join(claude.root, "sessions", `${process.pid}.json`));
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s2"))).toBe("claim: took over a phase 1 from a execute 1 (closed)\nclaim: their work is on main (on origin)");
    expect(originClaims()).toContain(`"sessionId":"s2"`);
    expect(originClaims()).toContain(`"takenFrom":"s1"`);
  });

  test("release after another machine took the phase over says who, and exits clean", async () => {
    claude = createTree("spec-claim-claude-");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    const sha = repo.git("--git-dir", repo.origin, "rev-parse", "refs/spec-claims/a/1");
    const desktop = gitAt(repo.clone(`desktop-${Date.now()}`).dir, isolatedRunner);
    const theirs = { spec: "a", phase: "1", sessionId: "t1", workspace: "/Users/taras/crm", claimedAt: NOW.toISOString(), takenFrom: "s1" };
    pushClaim(desktop, { claim: theirs, holder: { user: "spec-tests", host: "desktop" } }, { kind: "at", sha });
    expect(await claimCommand(repo.dir, ["release", "a"], deps("s1"))).toBe("claim: phase 1 was taken over by spec-tests@desktop <1m ago; your work is on main");
    expect(originClaims()).toContain(`"sessionId":"t1"`);
  });

  test("take-over takes a live local claim, names their branch, and their release says who took it", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"));
    expect(await claimCommand(repo.dir, ["take", "a", "1", "--take-over"], deps("s2"))).toBe("claim: took over a phase 1 from a execute 1 (live)\nclaim: their work is on main (on origin)");
    expect(await claimCommand(repo.dir, ["release", "a"], deps("s1"))).toBe("claim: phase 1 was taken over by spec-tests@laptop <1m ago; your work is on main");
  });

  test("take-over takes another machine's claim and names their branch", async () => {
    claude = createTree("spec-claim-claude-");
    const desktop = gitAt(repo.clone(`desktop-${Date.now()}`).dir, isolatedRunner);
    const theirs = { spec: "a", phase: "1", sessionId: "t1", sessionName: "a execute 1", workspace: "/Users/taras/crm", branch: "feat/taras", claimedAt: NOW.toISOString() };
    pushClaim(desktop, { claim: theirs, holder: { user: "spec-tests", host: "desktop" } }, { kind: "absent" });
    expect(await claimCommand(repo.dir, ["take", "a", "1", "--take-over"], deps("s1"))).toBe(
      "claim: took over a phase 1 from spec-tests@desktop (a execute 1)\nclaim: their work is on feat/taras (not on origin)",
    );
    expect(originClaims()).toContain(`"takenFrom":"t1"`);
  });

  test("take-over takes a phase in progress in another worktree", async () => {
    claude = createTree("spec-claim-claude-");
    expect(await claimCommand(repo.dir, ["take", "a", "2", "--take-over"], deps("s1"))).toBe("claim: took a phase 2");
    expect(await claimCommand(repo.dir, ["take", "a", "9", "--take-over"], deps("s1"))).toBe("claim refused: phase 9 is not in a");
  });

  test("an unreachable origin keeps the local claim and says so", async () => {
    claude = createTree("spec-claim-claude-");
    const stray = repo.clone(`stray-${Date.now()}`);
    stray.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    expect(await claimCommand(stray.dir, ["take", "a", "1"], deps("s1"))).toBe("claim: took a phase 1\nclaim: origin unreachable; claimed locally only");
    expect(await claimCommand(stray.dir, ["release", "a"], deps("s1"))).toContain("claim refused:");
    expect(existsSync(join(stray.dir, ".git/spec-board/claims/a#1.json"))).toBeTrue();
  });
});
