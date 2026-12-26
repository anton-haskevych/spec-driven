import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { workersOf } from "../crew/read-workers";
import { createContextFixture } from "./context-fixture";
import type { Runner } from "../core/run";
import { unsentChanges } from "../record/unsent";
import { giveBack } from "../sync/give-back";
import { openUpkeep } from "../sync/keep-current";
import { giveBackPorts } from "../sync/sender-ports";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo, recordPhase } from "./joined-repo";
import { valueOf } from "./hub-fixture";
import { packagedFixture } from "./packaged-entry-fixture";
import { phaseDoc, task } from "./record-factories";
import { lookHere, sendHere } from "./send-here";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let origin: TestRepo;
let repo: WorkingCopy;
let f: ReturnType<typeof packagedFixture>;

beforeEach(() => {
  tree = createTree("pkg-entry-");
  origin = repoWithOrigin("pkg-origin-");
  repo = origin.clone("pilot");
  f = packagedFixture(tree, repo);
  const fixture = createContextFixture();
  cpSync(join(fixture.project, "docs"), join(repo.dir, "docs"), { recursive: true });
  fixture.cleanup();
});
afterEach(() => { f?.stop(); origin?.cleanup(); tree?.cleanup(); });

// One phase from its start to its hand-off, typed by two Codex chats in a copy of the package, with a Codex server that
// only knows the chats. Nothing starts Claude.
test("a phase is started, worked on and handed over through the packaged entry alone", async () => {
  const { root, revision, cli, fixtureDaemon } = f;
  const home = dirname(root);
  const chat = (id: string, cwd = repo.dir) => {
    const { env, bin } = fixtureDaemon(id, home, "active", cwd);
    const claude = join(bin, "claude-ran");
    writeFileSync(join(bin, "claude"), `#!/bin/sh\ntouch "${claude}"\nexit 99\n`, { mode: 0o755 });
    async function type(...argv: string[]) {
      const { stdout, stderr, code } = await cli(argv, { ...env, HOME: home, GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "tester", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "tester", GIT_COMMITTER_EMAIL: "test@example.com" }, cwd);
      expect(code, stdout + stderr).toBe(0);
      expect(existsSync(claude)).toBeFalse();
      return stdout;
    }
    return type;
  };
  const dir = "docs/specs/checkout";
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: off\n---\n");
  appendFileSync(join(repo.dir, dir, "phases/phase-2.md"), "- [ ] total the receipts\n");
  repo.commitAll("Original plan");
  repo.git("push", "origin", "HEAD:main");

  const first = chat("01ab1234-1234-7123-a123-123456789abc");
  expect(await first("spec-status", "checkout")).toContain("checkout · left: code 1");
  const start = await first("--skill", join(root, "skills/spec-execute/SKILL.md"), "--request", "checkout 2", "--revision", revision);
  for (const part of [join(root, "skills/spec/execute.md"), "Picked: Phase 2"]) expect(start).toContain(part);
  const placed = /^Tree: (.+?) ·/m.exec(await first("trees", "place", "checkout", "2"))?.[1] ?? "";
  expect(placed).toStartWith(home + "/");

  const thread = "01ab1234-1234-7123-a123-123456789def", worker = chat(thread, placed);
  const rows = () => valueOf(workersOf(realpathSync.native(join(repo.dir, ".git"))));
  expect(await worker("claim", "take", "checkout", "2")).toContain("claim: took");
  expect(rows()).toMatchObject([{ session: "codex-" + thread, host: "codex", spec: "checkout", target: "2", cwd: placed, state: "started", slot: 1 }]);
  expect(await first("claim", "take", "checkout", "2")).toContain("claim refused");
  expect(await worker("phase", "tick", "checkout", "2", "#1")).toContain("ticked");
  const note = join(home, "note.md");
  writeFileSync(note, "Check receipt totals next.");
  await worker("phase", "note", "checkout", "2", "--file", note);
  repo.git("-C", placed, "add", dir);
  repo.git("-C", placed, "commit", "-m", "Handoff");
  expect(await worker("publish-docs", "checkout")).toContain("published");
  expect(await worker("claim", "release", "checkout")).toContain("claim: released");
  await worker("session", "end");
  expect(rows()).toMatchObject([{ state: "released" }]);

  repo.git("pull", "--ff-only", "origin", "main");
  expect(await first("spec", "resume checkout")).toContain("Check receipt totals next.");
}, 60_000);

test("inspecting the package asks no Codex server", async () => {
  const { root, version, revision } = f, { env, methods } = f.fixtureDaemon();
  const { stdout, code } = await f.cli(["--assets"], env);
  expect([code, JSON.parse(stdout)]).toEqual([0, { root, version, revision }]);
  expect(methods).toEqual([]);
});

// Nobody sends in the background of a test, so this one plays the sender between the commands.
test("a phase on the board is handed off, taken on and closed by two Codex chats, across a lost network and a lost answer", async () => {
  const hub = process.env.SPEC_HUB, joined = joinedRepo("pkg-joined-", [phaseDoc({ id: "2", file: "phases/phase-2.md", tasks: [task({ id: "2.1", done: true })] })]), pilot = joined.clone("pilot");
  const g = packagedFixture(createTree("pkg-joined-entry-"), pilot), home = dirname(g.root);
  const commonDir = realpathSync.native(join(pilot.dir, ".git")), A = "01ab1234-1234-7123-a123-123456789aaa", B = "01ab1234-1234-7123-a123-123456789bbb";
  process.env.SPEC_HUB = join(home, "hub");
  try {
    const chat = (id: string, cwd: string) => {
      const { env } = g.fixtureDaemon(id, home, "active", cwd);
      return async (...argv: string[]) => (await g.cli(argv, { ...env, HOME: home, SPEC_HUB: join(home, "hub"), GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "tester", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "tester", GIT_COMMITTER_EMAIL: "test@example.com" }, cwd)).stdout;
    };
    const note = (text: string) => { const file = join(home, "note.md"); writeFileSync(file, text); return ["phase", "note", "alpha", "2", "--file", file]; };
    const clear = ["phase", "note", "alpha", "2", "--clear"], onBoard = () => recordPhase(joined, "2").handoff;
    const edits = () => joined.git("log", "--format=%s|%(trailers:key=Spec-Change,valueonly)", "refs/spec-board-remote/record").split("\n").filter((line) => line.startsWith("record: note"));
    await lookHere(pilot.dir, isolatedRunner);
    const said = await chat("01ab1234-1234-7123-a123-123456789ccc", pilot.dir)("trees", "place", "alpha", "2"), placed = /^Tree: (.+?) ·/m.exec(said)?.[1] ?? "";
    expect(placed, said).toStartWith(home + "/");
    const first = chat(A, placed), second = chat(B, placed);
    expect(await first("claim", "take", "alpha", "2")).toContain("claim: took");
    expect(await first(...clear)).toContain("no hand-off note");
    await first(...note("Draft"));
    await first(...note("Check the totals next."));
    await sendHere({ commonDir }, isolatedRunner);
    expect(onBoard()).toMatchObject({ by: A, note: "Check the totals next.", actor: { ref: { source: { runtime: "codex" }, id: A } } });
    expect(await second("spec", "resume alpha")).toContain("Check the totals next.");

    renameSync(joined.origin, joined.origin + ".away");
    expect(await first(...clear)).toContain("not sent yet");
    expect(await first(...clear)).toContain("not sent yet");
    renameSync(joined.origin + ".away", joined.origin);
    expect(onBoard()?.by).toBe(A);
    const finished = first("finish", "alpha"), upkeep = valueOf(openUpkeep(commonDir, isolatedRunner, isolatedAsyncRunner));
    while (upkeep.hub.db.query("SELECT 1 FROM closings").get() === null) await Bun.sleep(20);

    // The remote takes it, and nobody hears that.
    let unheard = 0;
    const deaf: Runner = { run(argv, options) {
      const done = isolatedRunner.run(argv, options);
      if (!argv.includes("push") || !argv.some((arg) => arg.includes("spec-board/record"))) return done;
      unheard++;
      return { code: 128, stdout: "", stderr: "fatal: the remote end hung up unexpectedly" };
    } };
    await sendHere({ commonDir }, deaf);
    expect(onBoard()).toBeUndefined();
    expect(unheard).toBeGreaterThan(0);
    await sendHere({ commonDir }, isolatedRunner);
    expect(await finished).toContain("Yes, you can close.");
    expect([edits().length, new Set(edits()).size]).toEqual([3, 3]);

    expect(valueOf(unsentChanges(upkeep.hub, upkeep.project))).toEqual([]);
    await giveBack(giveBackPorts(upkeep, commonDir, isolatedRunner, Date.now)!, () => true);
    upkeep.close();
    expect(pilot.git("ls-remote", "origin", "refs/spec-claims/*")).toBe("");
    expect(recordPhase(joined, "2").tasks).toMatchObject([{ id: "2.1", done: true }]);
  } finally {
    process.env.SPEC_HUB = hub;
    g.stop();
    joined.cleanup();
  }
}, 60_000);
