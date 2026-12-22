import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimFile } from "../claims/store";
import { crewCheck } from "../commands/crew/check";
import { newRunFile, withLaunched } from "../crew/run-state";
import { liveSession } from "./factories";
import { agentList, turn } from "./crew-check-fixture";
import { crewDepsOn } from "./crew-fake-deps";
import { stubRunner } from "./stub-runner";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

const CREW = "Crew: needs you 0 (in-flight.md) · say if wrong 1 · PR group ready A · next nothing · servers stopped none";

describe("crew check", () => {
  let repo: TestRepo;
  let home: string;
  let tree: WorkingCopy;
  afterEach(() => {
    repo?.cleanup();
    rmSync(home, { recursive: true, force: true });
  });

  function setUp(title: string, lastTurn: string, launchedAt = "2000-01-01T00:00:00Z") {
    repo = repoWithOrigin("crew-check-");
    repo.write("README.md", "x\n");
    repo.commitAll("init");
    repo.git("push", "-q", "-u", "origin", "main");
    tree = repo.addWorktree("tree-a", "feat/checkout-pr-a");
    tree.write("a.ts", "a\n");
    tree.commitAll("[handoff] checkout: phase 1 done");
    tree.git("push", "-q", "-u", "origin", "feat/checkout-pr-a");
    const crew = join(repo.dir, ".git", "spec-board", "crew");
    mkdirSync(crew, { recursive: true });
    const run = newRunFile({ overseer: "own", runner: "anton-haskevych", started: "2026-10-12T20:00:00-07:00", caps: { workers: 1, babysitters: 1 } });
    writeFileSync(join(crew, "run.md"), withLaunched(run, [{ id: "f1a579ba", title, at: launchedAt }]));
    home = mkdtempSync(join(tmpdir(), "crew-home-"));
    mkdirSync(join(home, "projects", "-tree-a"), { recursive: true });
    writeFileSync(join(home, "projects", "-tree-a", "f1a579ba-0000.jsonl"), turn(lastTurn));
  }

  function deps(extra: Parameters<typeof crewDepsOn>[1] = {}) {
    const host = stubRunner(agentList(tree.dir));
    return crewDepsOn({
      run(argv, options) { return argv[0] === "claude" ? host.run(argv) : isolatedRunner.run(argv, options); },
    }, { claudeHome: home, ...extra });
  }

  function claim(phase: string, sessionId: string) {
    const dir = join(repo.dir, ".git", "spec-board", "claims");
    mkdirSync(dir, { recursive: true });
    writeFileSync(claimFile(dir, "checkout", phase), JSON.stringify({ spec: "checkout", phase, sessionId, workspace: tree.dir, branch: "feat/checkout-pr-a", claimedAt: "2026-10-12T20:00:00Z" }));
  }

  test("clean, pushed, handed off, claim released: ok with the Crew: line", async () => {
    setUp("checkout execute 1", `Done.\n${CREW}\nHanded off.`);
    expect(await crewCheck(repo.dir, ["f1a579ba"], deps())).toBe(`Close-out: ok · ${CREW}`);
    writeFileSync(join(home, "projects", "-tree-a", "f1a579ba-0000.jsonl"), turn(""));
    expect(await crewCheck(repo.dir, ["f1a579ba"], deps())).toStartWith("Close-out: ok");
    tree.write("next.ts", "local");
    tree.commitAll("local");
    expect(await crewCheck(repo.dir, ["f1a579ba"], deps())).toContain("commits not on origin");
    const run = join(repo.dir, ".git/spec-board/crew/run.md");
    writeFileSync(run, readFileSync(run, "utf8").replace("2000-01-01T00:00:00Z", new Date(Date.now() + 3600000).toISOString()));
    expect(await crewCheck(repo.dir, ["f1a579ba"], deps())).toContain("no [handoff] commit since launch");
  });

  test("a dirty tree, an unpushed commit and a live claim are each named", async () => {
    setUp("checkout execute 1", CREW);
    tree.write("b.ts", "b\n");
    tree.commitAll("wip");
    tree.write("c.ts", "c\n");
    claim("1", "f1a579ba-0000");
    const result = await crewCheck(repo.dir, ["f1a579ba"], deps({ sessions: [liveSession({ sessionId: "f1a579ba-0000" })] }));
    expect(result).toBe(`Close-out: missing uncommitted changes in ${tree.dir}, commits not on origin, claim still live`);
  });
});
