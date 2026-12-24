import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { phaseCommand } from "../commands/phase";
import { recordCommand } from "../commands/record";
import type { WorkingCopy } from "./git-repo";
import { isolatedRunner, type TestRepo } from "./git-repo";
import { joinedRepo, recordPhase } from "./joined-repo";
import { phaseDoc, task } from "./record-factories";
import { roundFor } from "./after-round";
import { phaseDeps, recordDeps } from "./command-deps";

const NOW = new Date("2026-11-12T10:00:00Z");
// Each tick is a push and a record write against a local origin: about a second apiece on a loaded Mac.
const REAL_GIT_MS = 30_000;

function session(copy: WorkingCopy, id: string) {
  const deps = phaseDeps({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: id }, now: () => NOW });
  return {
    copy,
    work(file: string) {
      copy.write(`src/${file}.ts`, `${file}\n`);
      copy.commitAll(file);
      return copy.git("rev-parse", "HEAD");
    },
    tick: (phase: string, task: string, ...flags: string[]) => phaseCommand(copy.dir, ["tick", "alpha", phase, task, ...flags], deps),
  };
}

describe("phase tick on a joined spec (real git)", () => {
  let repo: TestRepo;
  let a: ReturnType<typeof session>;
  let b: ReturnType<typeof session>;

  beforeAll(() => {
    repo = joinedRepo("spec-record-tick-");
    a = session(repo.clone("pr-a"), "sa");
    b = session(repo.clone("pr-b"), "sb");
    a.copy.git("checkout", "-q", "-b", "feat/alpha-pr-a");
    b.copy.git("checkout", "-q", "-b", "feat/alpha-pr-b");
  });

  afterAll(() => repo.cleanup());

  test("two machines tick the same phase and the next one, and all four land (the Nov 11 case)", async () => {
    const shaA = a.work("a1");
    await roundFor(a.copy.dir, new Date());
    expect(await a.tick("2", "2.3")).toBe(`tick: phase 2 · 2.3 done (${shaA.slice(0, 7)} on origin/feat/alpha-pr-a) · saved here, not sent yet`);
    const shaB = b.work("b1");
    expect(await b.tick("2", "2.4")).toBe(`tick: phase 2 · 2.4 done (${shaB.slice(0, 7)} on origin/feat/alpha-pr-b) · saved here, not sent yet`);
    a.work("a2");
    expect(await a.tick("2", "2.5")).toStartWith("tick: phase 2 · 2.5 done");
    b.work("b2");
    expect(await b.tick("3", "3.1")).toStartWith("tick: phase 3 · 3.1 done");

    expect(recordPhase(repo, "2").tasks.map((task) => [task.id, task.done, task.doneIn])).toEqual([["2.3", true, "pr-a"], ["2.4", true, "pr-b"], ["2.5", true, "pr-a"]]);
    expect(recordPhase(repo, "2").tasks[0]?.evidence).toBe(`${shaA} on origin/feat/alpha-pr-a`);
    expect(recordPhase(repo, "3").tasks[0]).toMatchObject({ id: "3.1", done: true, doneBy: "sb" });
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/feat/alpha-pr-a")).toBe(a.copy.git("rev-parse", "HEAD"));
    expect(await a.tick("2", "2.4")).toMatch(/^tick: refused, nothing written\. 2\.4 was closed <1m ago by the session in tree pr-b \([0-9a-f]{7}\)\.$/);

    a.work("a3");
    a.copy.write("src/loose.ts", "not committed\n");
    expect(await a.tick("3", "3.2")).toEndWith("· 1 edited file is not in this commit · saved here, not sent yet\nPhase 3 complete — run update.md → Close the phase");
  }, REAL_GIT_MS);
});

describe("a tick whose commit the branch can't take (real git)", () => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = joinedRepo("spec-record-tick-refuse-", [
      phaseDoc({ id: "2", file: "phases/phase-2.md", tasks: [task({ id: "2.3", text: "three" }), task({ id: "2.4", text: "Gate: design agreed with Anton", gate: true })] }),
    ]);
  });
  afterAll(() => repo.cleanup());

  test("is given back, and the task stays open", async () => {
    const theirs = session(repo.clone("theirs"), "st");
    theirs.copy.git("checkout", "-q", "-b", "feat/alpha-pr-a");
    theirs.work("theirs");
    theirs.copy.git("push", "-q", "origin", "feat/alpha-pr-a");
    const mine = session(repo.clone("mine"), "sm");
    mine.copy.git("checkout", "-q", "-b", "feat/alpha-pr-a");
    mine.work("mine");
    await roundFor(mine.copy.dir, new Date());
    await mine.tick("2", "2.3");
    expect(await recordCommand(mine.copy.dir, ["status"], recordDeps({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "sm" } }))).toMatch(/Your tick on alpha 2\.3 \(text three\) was not kept: [0-9a-f]{7} is no longer on feat\/alpha-pr-a/);
    expect(recordPhase(repo, "2").tasks[0]?.done).toBe(false);
  }, REAL_GIT_MS);
});
