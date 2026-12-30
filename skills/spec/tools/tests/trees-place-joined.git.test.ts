import { heldInHub } from "./claims-in-hub";
import { hubFolder } from "./hub-fixture";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { loadBoardInputs } from "../board/load";
import { loadClaimWorld } from "../claims/world";
import { takeRefusal } from "../claims/rules";
import { valueOf as unwrap } from "./hub-fixture";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { RunOptions } from "../core/run";
import { phaseDocPath, prDocPath, specDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { claimCommand } from "../commands/claim";
import { placeTree, type PlaceDeps } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { phaseDoc, prDoc, specDoc, task } from "./record-factories";
import { checkFirstCommands } from "./crew-first-commands";
import { clearUnsent, saveUnsent } from "./unsent-fixture";
import { createTree, type Tree } from "./tree";

describe("trees place for a joined spec (real git)", () => {
  let repo: TestRepo;
  let claude: Tree;
  let home: string;
  let elsewhere: string;
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const deps = (): PlaceDeps => ({ runner, asyncRunner: isolatedAsyncRunner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: "me" }, home });

  beforeAll(() => {
    repo = repoWithOrigin("spec-place-joined-");
    home = realpathSync(repo.root);
    claude = createTree("spec-place-joined-claude-");
    repo.write("docs/specs/alpha/ledger/INDEX.md", "# Ledger\n");
    repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/alpha/progress.md", "> On the board since 2026-11-11.\n");
    repo.write("docs/specs/alpha/phases/phase-1.md", "---\nneeds: []\npr: A\n---\n- [ ] frozen\n");
    repo.write("docs/specs/broken/CLAUDE.md", "# Broken");
    repo.write("docs/specs/broken/progress.md", "> On the board since 2026-11-11.\n- [ ] Phase 1 → `phases/phase-1.md`\n");
    repo.commitAll("alpha on base");
    repo.git("push", "-q", "origin", "main");
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw new Error("no origin");
    const docs = {
      [specDocPath("alpha")]: specDoc({ name: "alpha", phases: ["1", "2", "3", "4"], layout: 2 }),
      [phaseDocPath("alpha", "3")]: phaseDoc({ id: "3", pr: "C", tasks: [task({ id: "3.1", done: true })] }),
      [prDocPath("alpha", "C")]: prDoc({ group: "C", state: "open", branch: "feat/elsewhere", number: 31 }),
      [phaseDocPath("alpha", "4")]: phaseDoc({ id: "4", tasks: [task({ id: "4.1" }), task({ id: "4.2" })] }),
      [specDocPath("broken")]: specDoc({ name: "broken", phases: ["1"], layout: 2 }),
      [phaseDocPath("broken", "1")]: phaseDoc({ tasks: [task({ done: true })] }),
      [prDocPath("broken", "default")]: { state: "open" },
      [phaseDocPath("alpha", "1")]: phaseDoc({ id: "1", file: "phases/phase-1.md", pr: "B", tasks: [task({ id: "1.1", text: "item" })] }),
      [phaseDocPath("alpha", "2")]: phaseDoc({ id: "2", file: "phases/phase-2.md", tasks: [
        task({ id: "2.1", text: "half", done: true, evidence: `${repo.git("rev-parse", "HEAD").trim()} on origin/feat/elsewhere` }),
        task({ id: "2.2", text: "rest" }),
      ] }),
    };
    const commit = port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "record: join alpha");
    if (!commit.ok) throw new Error(commit.reason);
    port.push(commit.value, { kind: "absent" });
    elsewhere = join(home, "elsewhere");
    repo.git("worktree", "add", "-q", "-b", "feat/elsewhere", elsewhere);
  });
  afterAll(() => {
    repo.cleanup();
    claude.cleanup();
  });

  test("takes the PR group from the record, not the frozen phase file", async () => {
    const placed = await placeTree({ spec: "alpha", phase: "1" }, placeDepsFor(repo.dir, deps()));
    expect(placed).toMatchObject({ ok: true, value: { branch: "feat/alpha-pr-b" } });
    if (!placed.ok) throw Error(placed.reason);
    await checkFirstCommands(repo.dir, placed.value.path, deps());
  });

  test("an unreadable PR cannot make a frozen phase available", async () => {
    const claim = await claimCommand(repo.dir, ["take", "broken", "1"], { ...deps(), host: "mac", now: new Date() });
    expect(claim).toContain("unreadable PR");
    expect(heldInHub(gitAt(repo.dir, isolatedRunner)).filter(({ spec }) => spec === "broken")).toEqual([]);
    expect(repo.git("--git-dir", repo.origin, "for-each-ref", "refs/spec-claims/broken")).toBe("");
  });

  test("joined decisions agree with the local board before and after a queued tick", async () => {
    using hub = hubFolder();
    const now = new Date();
    const git = gitAt(repo.dir, isolatedRunner);
    const compare = async (queued: boolean) => {
      const board = unwrap(await loadBoardInputs(repo.dir, { local: true, readNow: "own" }, deps(), now));
      const scoped = unwrap(await loadClaimWorld(repo.dir, hub.open(), { ...deps(), now, host: "mac" }, { action: "take", spec: "alpha" }));
      expect(scoped.context.baseStates.get("alpha")?.phases).toEqual(board.states.get("alpha")!.phases);
      for (const phase of ["1", "2", "3", "4"]) {
        const busy = phase === "2" || phase === "3" || (queued && phase === "4");
        const expected = busy ? "phase " + phase + " is in progress in " + elsewhere : undefined;
        for (const activity of [board.joinedActivity, scoped.activity]) {
          expect(takeRefusal("alpha", phase, { activity, baseState: board.states.get("alpha"), currentPath: board.currentPath })).toBe(expected);
        }
      }
    };
    await compare(false);
    const args = { spec: "alpha", phase: "4", task: "4.1", session: "other", tree: "elsewhere",
      at: now.toISOString(), evidence: "a".repeat(40) + " on origin/feat/elsewhere", unpushed: true };
    saveUnsent(git, { command: "tick", args });
    try { await compare(true); } finally { clearUnsent(git); }
  });

  test("a task done on another tree's branch: claim take refuses the phase and trees place returns that tree", async () => {
    const reads: string[] = [];
    const claim = await claimCommand(repo.dir, ["take", "alpha", "2"], {
      ...deps(), now: new Date(), host: "laptop",
      runner: { run(argv, options) {
        if (argv.includes("worktree") && argv.includes("list")) reads.push("list");
        if (argv.some(arg => arg.includes("ahead-behind:"))) reads.push("scan");
        return runner.run(argv, options);
      } },
    });
    expect(claim).toStartWith(`claim refused: phase 2 is in progress in ${elsewhere}`);
    expect(reads).toEqual(["list"]);
    expect(await placeTree({ spec: "alpha", phase: "2" }, placeDepsFor(repo.dir, deps()))).toMatchObject({ ok: true, value: { path: elsewhere } });
  });
});
