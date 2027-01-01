import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { forgetClaims, heldInHub, holdInHub, pushClaim, putClaim } from "./claims-in-hub";
import { roundFor } from "./after-round";
import { sendHere } from "./send-here";
import { claimCommand as claimHere, type ClaimDeps } from "../commands/claim";
import { placesInHub } from "../commands/crew/phase-places";
import { projectCrews } from "../crew/project-crews";
import { change } from "../hub/change";
import { hubFolder, valueOf } from "./hub-fixture";
import { noCodex, crewDepsOn } from "./crew-fake-deps";
import { gitAt } from "../core/git";
import { tellHub } from "../workspaces/clone-hub";
import type { RunOptions } from "../core/run";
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
  // With the look that begins behind every command, and with what whoever sends does after it.
  const claimCommand = async (dir: string, args: readonly string[], given: ClaimDeps): Promise<string> => {
    await roundFor(dir, new Date());
    const said = await claimHere(dir, args, given);
    await sendHere({ commonDir: join(realpathSync(dir), dir === repo.dir || dir === main ? ".git" : "") }, runner);
    return said;
  };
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
    forgetClaims(gitAt(main, isolatedRunner));
    for (const ref of repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(refname)", "refs/spec-claims").split("\n").filter(Boolean)) {
      repo.git("--git-dir", repo.origin, "update-ref", "-d", ref);
    }
    claude?.cleanup();
    hub?.[Symbol.dispose]();
    hub = undefined;
  });

  let hub: ReturnType<typeof hubFolder> | undefined;
  function inHub(cwd: string, session: string) {
    hub = hubFolder();
    const crew = crewDepsOn(runner, { env: { CLAUDE_CODE_SESSION_ID: session } });
    const crews = valueOf(projectCrews(hub.open(), main, runner, () => NOW.getTime()));
    return { crew, crews, places: placesInHub(crews, cwd, crew), workers: () => crews.store.read().workers };
  }
  afterAll(() => repo.cleanup());

  test("a claim taken in a tree reaches origin, and its branch with it", async () => {
    claude = createTree("spec-claim-claude-");
    const tree = repo.addWorktree("fresh", "feat/fresh");
    tree.write("src/work.ts", "work\n");
    tree.commitAll("work");
    const actor = deps("s9");
    const { places, workers } = inHub(realpathSync(tree.dir), "s9");
    actor.places = places;
    expect(await claimCommand(tree.dir, ["take", "a", "1"], actor)).toBe("claim: took a phase 1");
    expect(workers()).toMatchObject([{ session: "s9", state: "started", slot: 1, claimedAt: expect.any(Number) }]);
    expect(await claimCommand(tree.dir, ["take", "a", "1"], actor)).toContain("already yours");
    expect(await claimCommand(repo.dir, ["release", "a"], actor)).toContain("original checkout");
    expect(workers()).toMatchObject([{ state: "started" }]);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/feat/fresh")).toBe(tree.git("rev-parse", "HEAD"));
    expect(await claimCommand(tree.dir, ["release", "a"], actor)).toContain("goes back by itself");
    expect(workers()).toMatchObject([{ state: "released" }]);
    // A PR that is in review isn't started again, and nobody goes on at a merged one.
    tree.commitAll("next");
    for (const [state, says] of [["OPEN", "is in review"], ["MERGED", "is merged. Don't commit here"]] as const) {
      tellHub(gitAt(repo.dir, isolatedRunner), (hub, project) => change(hub, (db) => (db.run("INSERT OR REPLACE INTO pulls (project, number, branch, state, draft) VALUES (?, 7, 'feat/fresh', ?, 0)", [project, state]), { ok: true, value: undefined, events: "bookkeeping" })));
      expect(await claimCommand(tree.dir, ["take", "a", "1"], actor)).toContain(says);
      expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/feat/fresh")).toBe(tree.git("rev-parse", "HEAD~"));
      expect(await claimCommand(tree.dir, ["release", "a"], actor)).toContain("goes back by itself");
    }
    // Once the branch has the merge, it is open for work again.
    repo.git("merge", "-q", "--squash", "feat/fresh");
    repo.commitAll("work (#8)");
    repo.git("push", "-q", "origin", "main");
    const merged = { number: 8, headRefName: "feat/fresh", state: "MERGED", baseRefName: "main", isCrossRepository: false, mergeCommit: { oid: repo.git("rev-parse", "HEAD") }, url: "u" };
    await roundFor(tree.dir, new Date(), [merged]);
    expect(await claimCommand(tree.dir, ["take", "a", "1"], actor)).toContain("PR #8 of feat/fresh is merged. Don't commit here");
    await claimCommand(tree.dir, ["release", "a"], actor);
    tree.git("merge", "-q", "--no-edit", "main");
    expect(await claimCommand(tree.dir, ["take", "a", "1"], actor)).toBe("claim: took a phase 1");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/feat/fresh")).toBe(tree.git("rev-parse", "HEAD"));
    await claimCommand(tree.dir, ["release", "a"], actor);
    repo.git("worktree", "remove", "--force", tree.dir);
  }, 20_000);

  test("spec.ts refuses a worker whose crew launch was closed", () => {
    claude = createTree("spec-claim-claude-");
    const { crews } = inHub(main, "overseer");
    const run = { id: "r", project: crews.project, commonDir: crews.commonDir, overseer: "overseer", runner: "spec-tests", state: "running", workers: 1, babysitters: 1, startedAt: 1 } as const;
    const phase = { project: crews.project, host: "claude", kind: "execute", spec: "a", target: "1", title: "a execute 1", madeAt: 1, cwd: main } as const;
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [run], workers: [
      { ...phase, id: "closed", run: "r", session: "abcdef12-worker", state: "ended", leftAt: 2, closing: {} }, { ...phase, id: "next", run: "r", session: "somebody", state: "started", slot: 1 }] } })));
    valueOf(change(crews.hub, (db) => { db.run("INSERT INTO moves (common_dir, move, at) VALUES (?, 'crew', 1)", [crews.commonDir]); return { ok: true, value: true, events: "bookkeeping" }; }));
    const taken = Bun.spawnSync([process.execPath, join(import.meta.dir, "../spec.ts"), "claim", "take", "a", "1"], { cwd: main, stdin: "ignore",
      env: { PATH: process.env.PATH, HOME: claude.root, SPEC_HUB: crews.hub.folder, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", CLAUDE_CODE_SESSION_ID: "abcdef12-worker" } });
    expect(taken.stdout.toString()).toContain("launch on a execute 1 was closed");
    expect(heldInHub(gitAt(main, isolatedRunner))).toEqual([]);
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
    let shutdown: "verified" | { unread: string } = { unread: "a command is still running" };
    const taker = deps("s2");
    const { places, crew, crews } = inHub(main, "s2");
    taker.places = places;
    crew.hosts.codex = { ...noCodex, list: async known => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: "finished", shutdown } })) };
    const old = { spec: "a", phase: "1", sessionId: "codex-t1", workspace: main, claimedAt: NOW.toISOString() }, holder = { user: "spec-tests", host: "laptop" };
    const pushed = pushClaim(gitAt(main, isolatedRunner), { claim: old, holder }, { kind: "absent" });
    if (pushed.kind !== "pushed") throw Error();
    putClaim(crews.hub, crews.project, old, { ...holder, sha: pushed.sha });
    holdInHub(gitAt(main, isolatedRunner), old, { ...holder, sha: pushed.sha });
    const take = () => claimCommand(repo.dir, ["take", "a", "1"], taker);
    expect(await take()).toContain("a command is still running");
    shutdown = "verified";
    expect(await take()).toContain("claim: took over a phase 1 from session codex-t1 (closed)");
    expect(await claimCommand(repo.dir, ["release", "a"], taker)).toContain("goes back by itself");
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
    const local = heldInHub(gitAt(main, isolatedRunner));
    const remote = originClaims();
    expect(remote).toContain(`refs/spec-claims/a/1 {"spec":"a","phase":"1","sessionId":"s1"`);
    liveSession("s2", "other");
    expect(await claimCommand(repo.dir, ["release", "a"], deps("s2"))).toBe("claim: nothing to release for a");
    expect(heldInHub(gitAt(main, isolatedRunner))).toEqual(local);
    expect(originClaims()).toBe(remote);
    expect(await claimCommand(repo.dir, ["release", "a"], deps("s1"))).toBe("claim: a phase 1 goes back by itself, once what this session saved is on origin");
    expect(heldInHub(gitAt(main, isolatedRunner))).toEqual([]);
    expect(originClaims()).toBe("");
    expect(await claimCommand(repo.dir, ["list"], deps("s1"))).toBe("claim: no claims");
  });

  test("a phase claimed from another machine is refused, and nothing is claimed here", async () => {
    claude = createTree("spec-claim-claude-");
    const desktop = gitAt(repo.clone(`desktop-${Date.now()}`).dir, isolatedRunner);
    const theirs = { spec: "a", phase: "1", sessionId: "t1", sessionName: "a execute 1", workspace: "/Users/taras/crm", claimedAt: NOW.toISOString() };
    pushClaim(desktop, { claim: theirs, holder: { user: "spec-tests", host: "desktop" } }, { kind: "absent" });
    const remote = originClaims();
    expect(remote).toContain('"sessionId":"t1"');
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"))).toBe(
      'claim refused: a phase 1 is claimed by spec-tests@desktop (a execute 1) <1m ago; say "take it over" to take it anyway',
    );
    expect(heldInHub(gitAt(main, isolatedRunner)).map(({ session }) => session)).toEqual(["t1"]);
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

  test("a namesake on another machine owns its ref also when a session of that name is gone here", async () => {
    claude = createTree("spec-claim-claude-");
    liveSession("s1", "a execute 1");
    const holder = { user: "spec-tests", host: "desktop" };
    installClaim({ holder });
    const before = originClaims();
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s1"))).toContain("claimed by spec-tests@desktop");
    await claimCommand(repo.dir, ["release", "a"], deps("s1"));
    expect(originClaims()).toBe(before);
    rmSync(join(claude.root, "sessions", `${process.pid}.json`));
    expect(await claimCommand(repo.dir, ["take", "a", "1"], deps("s2"))).toContain("claimed by spec-tests@desktop");
    expect(originClaims()).toBe(before);
  });

  test("even explicit takeover cannot replace qualified, malformed or mismatched remote claims", async () => {
    claude = createTree("spec-claim-claude-");
    for (const data of [
      { schemaVersion: 1, ref: { source: { runtime: "codex", key: "local" }, id: "s1" } },
      { schemaVersion: 42 }, { holder: {} }, { phase: "2" },
    ]) {
      const sha = installClaim(data);
      await claimCommand(repo.dir, ["take", "a", "1", "--take-over"], deps("s1"));
      expect(heldInHub(gitAt(main, isolatedRunner)), "it never counts as sent").toEqual([expect.objectContaining({ session: "s1", unsent: true })]);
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
    await roundFor(main, new Date());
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
    await roundFor(main, new Date());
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

  test("when origin doesn't answer the phase is taken here, and given back again without a trace", async () => {
    claude = createTree("spec-claim-claude-");
    await roundFor(main, new Date());
    const silent = { run: (argv: readonly string[], options?: RunOptions) => ["push", "fetch", "ls-remote"].some((verb) => argv.includes(verb)) ? { code: 128, stdout: "", stderr: "fatal: no answer" } : runner.run(argv, options) };
    expect(await claimHere(repo.dir, ["take", "a", "1"], { ...deps("s1"), runner: silent })).toBe("claim: took a phase 1");
    expect(heldInHub(gitAt(main, isolatedRunner))).toEqual([expect.objectContaining({ session: "s1", unsent: true })]);
    expect(await claimHere(repo.dir, ["release", "a"], { ...deps("s1"), runner: silent })).toBe("claim: released a phase 1");
    expect([heldInHub(gitAt(main, isolatedRunner)), originClaims()]).toEqual([[], ""]);
  });
});
