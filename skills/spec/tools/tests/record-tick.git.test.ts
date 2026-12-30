import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import { recordCommand } from "../commands/record";
import { gitAt } from "../core/git";
import { readCloudBranch } from "../crew/read-cloud-branch";
import { readReport } from "../crew/rules/cloud-report";
import { crewWithCloudWorkers } from "./cloud-carry";
import type { WorkingCopy } from "./git-repo";
import { isolatedRunner, type TestRepo } from "./git-repo";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { ALPHA_PHASES, joinedRepo, recordPhase } from "./joined-repo";
import { phaseDoc, task } from "./record-factories";
import { answerById } from "../commands/question/answer";
import { roundFor } from "./after-round";
import { sendsHere } from "./send-here";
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
    expect(await recordCommand(mine.copy.dir, ["status"], recordDeps({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "sm" } }))).toMatch(/Your tick on alpha 2\.3 \(text three\) is not on the board: [0-9a-f]{7} is no longer on feat\/alpha-pr-a/);
    expect(recordPhase(repo, "2").tasks[0]?.done).toBe(false);
  }, REAL_GIT_MS);
});

describe("a cloud worker's commits come home (real git)", () => {
  const LANE = "feat/alpha-pr-a", CLOUD = "cloud/alpha-2-1a2b3c4d", GATE = "Gate: design agreed with Anton";
  let repo: TestRepo;
  let worker: WorkingCopy;
  let here: ReturnType<typeof session>;
  let crew: ReturnType<typeof crewWithCloudWorkers>;
  let itself: ReturnType<typeof crew.add>;
  beforeAll(async () => {
    const [second, third] = ALPHA_PHASES as [PhaseDoc, PhaseDoc];
    repo = joinedRepo("spec-cloud-ticks-", [second, { ...third, tasks: [task({ id: "3.1", text: "one" }), task({ id: "3.2", text: GATE, gate: true })] }]);
    worker = repo.clone("cloud");
    here = session(repo.clone("here"), "s-overseer");
    here.copy.git("checkout", "-q", "-b", LANE);
    here.copy.git("push", "-q", "origin", LANE);
    worker.git("checkout", "-q", "-b", CLOUD);
    await roundFor(here.copy.dir, new Date());
    crew = crewWithCloudWorkers(here.copy.dir, { branch: LANE, now: NOW });
    itself = crew.add("1a2b3c4d", "2", here.copy.git("rev-parse", "HEAD"));
  });
  afterAll(() => { crew.close(); repo.cleanup(); });

  const says = (...paragraphs: string[]) => {
    worker.git("add", "-A");
    worker.git("commit", "-q", "--allow-empty", ...paragraphs.flatMap((each) => ["-m", each]));
    worker.git("push", "-q", "-f", "origin", "HEAD");
    return worker.git("rev-parse", "HEAD");
  };
  const onOrigin = (ref: string) => repo.git("--git-dir", repo.origin, "for-each-ref", "--format=%(objectname)", ref);
  const lane = () => onOrigin(`refs/heads/${LANE}`);
  const tasks = () => recordPhase(repo, "2").tasks.map(({ id, done, evidence }) => [id, done, evidence]);
  const SIGNED = "Co-Authored-By: Claude <c@example.com>";

  test("past a phase branch that moved and a key, each task with the commit that names it, and again changes nothing", async () => {
    says("Start", "Spec-Session: session_01");
    worker.write("src/reader.ts", "reader\n");
    const first = says("Read the notes", `Spec-Task: 2.3\n${SIGNED}`);
    here.copy.git("fetch", "-q", "origin", CLOUD);
    expect(await here.tick("2", "2.3", "--commit", first)).toBe(`tick: refused, nothing written. ${first.slice(0, 7)} is not on ${LANE} yet. Bring it there first.`);

    // Its folder has a commit that origin lacks. That one goes first, so the cloud's commits don't fit any more.
    const mine = here.work("mine");
    expect(await crew.carry()).toEqual([]);
    expect([lane(), tasks()[0]?.[1]]).toEqual([mine, false]);
    expect(crew.told).toEqual([expect.stringContaining(`Merge origin/${LANE} into your own branch`)]);
    expect(await crew.carry()).toEqual([]);
    expect(crew.told).toHaveLength(1);

    worker.git("fetch", "-q", "origin", LANE);
    worker.git("merge", "-q", "--no-ff", "FETCH_HEAD", "-m", "Merge the phase branch", "-m", "Spec-Ack: 1");
    const second = says("Name what was missing", `Spec-Task: 2.4\n${SIGNED}`);
    expect(await crew.carry()).toEqual([]);
    expect(tasks()).toEqual([["2.3", true, `${first} on origin/${LANE}`], ["2.4", true, `${second} on origin/${LANE}`], ["2.5", false, undefined]]);
    expect([lane(), here.copy.git("rev-parse", "HEAD")]).toEqual([second, second]);
    const board = onOrigin("refs/spec-board/record");
    await crew.carry();
    expect(onOrigin("refs/spec-board/record")).toBe(board);

    // Somebody's plain fetch brings the cloud's own branch here. The key still counts as not on origin.
    worker.write("src/key.ts", `const key = "${"AKIA" + "Q3EXAMPLE7KEYZZZ".slice(0, 16)}";\n`);
    says("With a key", `Spec-Task: 2.5\n${SIGNED}`);
    here.copy.git("fetch", "-q", "origin");
    await crew.carry();
    expect([lane(), itself.row().cloud?.returned?.at(-1)?.about, tasks()[2]?.[1]]).toEqual([second, "key", false]);
  }, REAL_GIT_MS);

  test("done: the documents reach main, the worker ends, and its branch goes once", async () => {
    worker.git("reset", "-q", "--hard", "HEAD~1");
    worker.write("docs/specs/alpha/technical.md", "# How the reader works\n");
    const last = says("Finish", "verify: passed", `Spec-Task: 2.5\nSpec-State: done\n${SIGNED}`);
    expect(await crew.carry()).toEqual([]);
    expect(tasks()[2]).toEqual(["2.5", true, `${last} on origin/${LANE}`]);
    expect(itself.row()).toMatchObject({ state: "ended", leftWhy: "finished its phase", closing: { doneTasks: ["2.3", "2.4", "2.5"] } });
    expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/alpha/technical.md")).toBe("# How the reader works");
    expect(lane()).toBe(here.copy.git("rev-parse", "HEAD"));
    for (const _ of ["gone", "asked again"]) {
      itself.lookAgain();
      expect([await crew.carry(), onOrigin(`refs/heads/${CLOUD}`), itself.row().cloud?.swept]).toEqual([[], "", true]);
    }
  }, REAL_GIT_MS);

  test("its question reaches the board once, and the answer goes back to it under one number until a commit confirms it", async () => {
    worker.git("fetch", "-q", "origin", LANE);
    worker.git("checkout", "-q", "-B", "cloud/alpha-3-1f2b3c4d", "FETCH_HEAD");
    const asking = crew.add("1f2b3c4d", "3", worker.git("rev-parse", "HEAD")), asked = () => recordPhase(repo, "3") && JSON.parse(repo.git("show", "refs/spec-board-remote/record:specs/alpha/questions/q1.json"));
    says("Ask about closed days", "Should a closed day show?\nRecommended: yes, greyed out.", `Spec-Session: session_04\nSpec-State: parked\n${SIGNED}`);
    const told = crew.told.length;
    for (const _ of ["asked", "asked again"]) expect(await crew.carry()).toEqual([]);
    expect(asked()).toMatchObject({ kind: "question", about: "alpha#3", question: "Should a closed day show?", recommend: "yes, greyed out.", askedBy: "cloud-1f2b3c4d" });
    expect(crew.told).toHaveLength(told);

    // From another computer.
    await answerById(here.copy.dir, { spec: "alpha", id: "q1", text: "No, hide them", asOverseer: false, ifVersion: undefined }, { runner: isolatedRunner, env: {}, now: () => NOW, seams: sendsHere(isolatedRunner) });
    for (const _ of ["answered", "still not confirmed"]) await crew.carry();
    expect(crew.told.slice(told)).toEqual([expect.stringMatching(/^Message 1\n\n(.|\n)*"Should a closed day show\?":\n.*: "No, hide them"/)]);
    says("Hide closed days", `Spec-Ack: 1\n${SIGNED}`);
    expect(await crew.carry()).toEqual([]);
    expect(asking.row().cloud?.question).toMatchObject({ answerNumber: 1 });
    expect(crew.told).toHaveLength(told + 1);
    asking.leaves();
    await crew.carry();
    expect(asking.row()).toMatchObject({ state: "ended", leftWhy: "was brought back to this computer" });
  }, REAL_GIT_MS);

  test("closed half way, then done with an approval open: the next one reads where the rest is, and a person is asked", async () => {
    const cutFrom = (branch: string) => { worker.git("fetch", "-q", "origin", LANE); worker.git("checkout", "-q", "-B", branch, "FETCH_HEAD"); return worker.git("rev-parse", "HEAD"); };
    const closed = crew.add("2b2b3c4d", "3", cutFrom("cloud/alpha-3-2b2b3c4d"), { leaves: { by: NOW.getTime(), why: "back" } });
    here.work("others");
    const rest = says("Half of it", "The parser is there, the printer is not.", "Spec-Session: session_02");
    expect(await crew.carry()).toEqual([]);
    expect(closed.row()).toMatchObject({ state: "ended", leftWhy: "was brought back to this computer" });
    expect(recordPhase(repo, "3").handoff?.note).toBe(`The parser is there, the printer is not.\n\nIts last commits did not fit on the phase's branch. They are on origin/${closed.branch}, up to ${rest.slice(0, 7)}.`);
    expect(onOrigin(`refs/heads/${closed.branch}`)).toBe(rest);

    const last = crew.add("3c2b3c4d", "3", cutFrom("cloud/alpha-3-3c2b3c4d"));
    says("All of it", "verify: passed", `Spec-Session: session_03\nSpec-Task: 3.1\nSpec-State: done\n${SIGNED}`);
    expect(await crew.carry()).toEqual([]);
    expect(last.row()).toMatchObject({ state: "ended", leftWhy: "finished its phase" });
    expect(recordPhase(repo, "3").tasks.map(({ done }) => done)).toEqual([true, false]);
    expect(JSON.parse(repo.git("show", "refs/spec-board-remote/record:specs/alpha/questions/q2.json"))).toMatchObject({ kind: "gate", about: "alpha#3:3.2", question: GATE, askedBy: "cloud-3c2b3c4d" });
  }, REAL_GIT_MS);

  test.each([["code", "cloud-worker-code.md"], ["check", "cloud-worker-without-code.md"]] as const)("the example commits for %s say what they are there for", (work, own) => {
    const examples = (name: string) => [...readFileSync(join(import.meta.dir, "../..", name), "utf8").matchAll(/```text\n(.*?)```/gs)].map(([, message = ""]) =>
      message.replace("<session id>", "cse_01").replace("<task id>", "2.3").replaceAll("<phase>", "2"));
    const [start = "", parked = "", confirmed = "", ...others] = examples("cloud-worker.md");
    const done = examples(own), last = done.pop()!, finished = done.pop()!;
    // Work without code also has the note before an outside change.
    expect([others, done.length]).toEqual([[], work === "check" ? 1 : 0]);
    const base = worker.git("rev-parse", "HEAD");
    worker.git("checkout", "-q", "-B", `cloud/alpha-2-${work}`);
    const phases = [phaseDoc({ id: "2", tasks: [task({ id: "2.3" }), task({ id: "2.4", text: "Gate: design agreed with Anton", gate: true })] })];
    const after = (message: string, answered?: { sha: string; number: number }) => {
      const sha = says(message);
      const commits = readCloudBranch(gitAt(worker.dir, isolatedRunner), { base, tip: sha });
      if (!commits.ok) throw new Error(commits.reason);
      return { sha, report: readReport(commits.value, { phase: "2", work, phases, answered }) };
    };
    expect(after(start).report).toMatchObject({ session: "cse_01", state: { kind: "working" }, problems: [] });
    for (const note of done) expect(after(note).report).toMatchObject({ tasks: [], noted: expect.stringContaining("To check:"), problems: [] });
    expect(after(finished).report).toMatchObject({ tasks: [{ id: "2.3" }], problems: [] });
    const asked = after(parked);
    expect(asked.report).toMatchObject({ state: { kind: "parked", question: expect.stringContaining("Recommended: yes") }, problems: [] });
    expect(after(confirmed, { sha: asked.sha, number: 1 }).report).toMatchObject({ state: { kind: "working" }, acknowledged: 1, problems: [] });
    expect(after(last, { sha: asked.sha, number: 1 }).report).toMatchObject({ state: { kind: "done", checks: expect.stringContaining("Say if wrong:") }, problems: [] });
  }, REAL_GIT_MS);
});
