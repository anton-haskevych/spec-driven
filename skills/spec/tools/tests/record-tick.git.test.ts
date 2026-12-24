import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import { recordCommand } from "../commands/record";
import { gitAt } from "../core/git";
import { readCloudBranch } from "../crew/read-cloud-branch";
import { readReport } from "../crew/rules/cloud-report";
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

describe("a cloud worker's commits close its tasks (real git)", () => {
  const LANE = "feat/alpha-pr-a", CLOUD = "cloud/alpha-2-1a2b3c4d";
  let repo: TestRepo;
  let worker: WorkingCopy;
  let here: ReturnType<typeof session>;
  let next: ReturnType<typeof session>;
  let base: string;
  beforeAll(async () => {
    repo = joinedRepo("spec-cloud-ticks-");
    worker = repo.clone("cloud");
    here = session(repo.clone("here"), "s-overseer");
    here.copy.git("checkout", "-q", "-b", LANE);
    here.copy.git("push", "-q", "origin", LANE);
    next = session(here.copy, "s-next-overseer");
    base = here.copy.git("rev-parse", "HEAD");
    worker.git("checkout", "-q", "-b", CLOUD);
    await roundFor(here.copy.dir, new Date());
  });
  afterAll(() => repo.cleanup());

  const says = (...paragraphs: string[]) => {
    worker.git("commit", "-q", "--allow-empty", ...paragraphs.flatMap((each) => ["-m", each]));
    return worker.git("rev-parse", "HEAD");
  };
  const onOrigin = (ref: string) => repo.git("--git-dir", repo.origin, "rev-parse", ref);
  const read = () => {
    worker.git("push", "-q", "origin", CLOUD);
    const commits = readCloudBranch(gitAt(here.copy.dir, isolatedRunner), { base, tip: onOrigin(`refs/heads/${CLOUD}`) });
    if (!commits.ok) throw new Error(commits.reason);
    return readReport(commits.value, { phase: "2", phases: [recordPhase(repo, "2"), recordPhase(repo, "3")] });
  };
  const land = (sha: string) => here.copy.git("push", "-q", "origin", `${sha}:refs/heads/${LANE}`);
  const tickAll = async (who: typeof here) => {
    const lines: string[] = [];
    for (const { id, sha } of read().tasks) lines.push(await who.tick("2", id, "--commit", sha));
    return lines;
  };

  test("also after the phase branch moved, and reading again changes nothing", async () => {
    says("Start", "Spec-Session: session_01");
    worker.write("src/reader.ts", "reader\n");
    worker.git("add", "-A");
    const first = says("Read the notes", "Spec-Task: 2.3\nCo-Authored-By: Claude <c@example.com>");
    says("Nothing to change", "It was there already.", "spec-task: 2.4", "Co-Authored-By: Claude <c@example.com>");
    expect(read()).toEqual({ tasks: [{ id: "2.3", sha: first }], state: { kind: "working" }, session: "session_01", acknowledged: 0, lastBody: "It was there already.",
      problems: [expect.stringContaining('"spec-task: 2.4"')] });

    expect(await here.tick("2", "2.3", "--commit", first)).toBe(`tick: refused, nothing written. ${first.slice(0, 7)} is not on ${LANE} yet. Bring it there first.`);
    expect(recordPhase(repo, "2").tasks[0]?.done).toBe(false);

    const other = repo.clone("other");
    other.git("checkout", "-q", "-b", LANE);
    other.write("src/theirs.ts", "theirs\n");
    other.commitAll("Their work\n\nSpec-Task: 3.1");
    other.git("push", "-q", "origin", LANE);
    worker.git("fetch", "-q", "origin", LANE);
    worker.git("merge", "-q", "--no-ff", "FETCH_HEAD", "-m", "Merge the phase branch", "-m", "Spec-Ack: 1");
    const last = says("Name what was missing", "Spec-Task: 2.4\nCo-Authored-By: Claude <c@example.com>");
    const report = read();
    expect(report).toMatchObject({ tasks: [{ id: "2.3", sha: first }, { id: "2.4", sha: last }], acknowledged: 1, problems: [] });

    land(last);
    expect(await tickAll(here)).toEqual([expect.stringContaining("2.3 done"), expect.stringContaining("2.4 done")]);
    expect(recordPhase(repo, "2").tasks.map(({ id, done, evidence }) => [id, done, evidence])).toEqual([["2.3", true, `${first} on origin/${LANE}`], ["2.4", true, `${last} on origin/${LANE}`], ["2.5", false, undefined]]);

    const after = onOrigin("refs/spec-board/record");
    for (const who of [here, next]) expect(await tickAll(who)).toEqual([expect.stringContaining("2.3 is already done"), expect.stringContaining("2.4 is already done")]);
    expect(onOrigin("refs/spec-board/record")).toBe(after);
    expect(onOrigin(`refs/heads/${LANE}`)).toBe(last);
    expect(here.copy.git("rev-parse", "HEAD")).toBe(base);
  }, REAL_GIT_MS);

  test("the example commits of cloud-worker.md say what they are there for", () => {
    const rules = readFileSync(join(import.meta.dir, "../../cloud-worker.md"), "utf8");
    const [start = "", finished = "", parked = "", confirmed = "", done = "", ...others] = [...rules.matchAll(/```text\n(.*?)```/gs)].map(([, message = ""]) =>
      message.replace("<session id>", "cse_01").replace("<task id>", "2.3").replaceAll("<phase>", "2"));
    expect(others).toEqual([]);
    worker.git("checkout", "-q", "-B", "cloud/alpha-2-examples", base);
    const phases = [phaseDoc({ id: "2", tasks: [task({ id: "2.3" }), task({ id: "2.4", text: "Gate: design agreed with Anton", gate: true })] })];
    const after = (message: string, answered?: { sha: string; number: number }) => {
      const sha = says(message);
      const commits = readCloudBranch(gitAt(worker.dir, isolatedRunner), { base, tip: sha });
      if (!commits.ok) throw new Error(commits.reason);
      return { sha, report: readReport(commits.value, { phase: "2", phases, answered }) };
    };
    expect(after(start).report).toMatchObject({ session: "cse_01", state: { kind: "working" }, problems: [] });
    expect(after(finished).report).toMatchObject({ tasks: [{ id: "2.3" }], problems: [] });
    const asked = after(parked);
    expect(asked.report).toMatchObject({ state: { kind: "parked", question: expect.stringContaining("Recommended: yes") }, problems: [] });
    expect(after(confirmed, { sha: asked.sha, number: 1 }).report).toMatchObject({ state: { kind: "working" }, acknowledged: 1, problems: [] });
    expect(after(done, { sha: asked.sha, number: 1 }).report).toMatchObject({ state: { kind: "done", checks: expect.stringContaining("312 tests pass") }, problems: [] });
  }, REAL_GIT_MS);
});
