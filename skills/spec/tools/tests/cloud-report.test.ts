import { describe, expect, test } from "bun:test";
import { readReport, type CloudCommit } from "../crew/rules/cloud-report";
import { phaseDoc, task } from "./record-factories";

const phases = [
  phaseDoc({ id: "2", tasks: [task({ id: "2.1" }), task({ id: "2.2" }), task({ id: "2.3", text: "Gate: design agreed with Anton", gate: true }), task({ id: "1.9", done: true })] }),
  phaseDoc({ id: "4", tasks: [task({ id: "4.1" }), task({ id: "2.7", text: "moved here" })] }),
];

// Notes as Git reads them. What a worker wrote elsewhere goes into the body only.
function commit(sha: string, notes: string[] = [], body = ""): CloudCommit {
  return { sha, subject: `work ${sha}`, body: [body, notes.join("\n")].filter(Boolean).join("\n\n"),
    notes: notes.map((line) => ({ name: line.split(":")[0] ?? "", value: line.slice(line.indexOf(":") + 1).trim() })) };
}

const start = commit("s0", ["Spec-Session: session_01"]);
const report = (commits: CloudCommit[], answered?: { sha: string; number: number }) => readReport([start, ...commits], { phase: "2", phases, answered });
const both = [commit("a1", ["Spec-Task: 2.1"]), commit("a2", ["Spec-Task: 2.2"])];

describe("tasks", () => {
  const rows: [string, CloudCommit[], [string, string][]][] = [
    ["in the order they were pushed, several on one commit", [commit("a1", ["Spec-Task: 2.2", "Spec-Task: 2.1"])], [["2.2", "a1"], ["2.1", "a1"]]],
    ["the first commit that names one keeps it", [...both, commit("a3", ["Spec-Task: 2.1"])], [["2.1", "a1"], ["2.2", "a2"]]],
    ["two in one line, names in any case", [commit("a1", ["spec-task: 2.1, 2.2"])], [["2.1", "a1"], ["2.2", "a1"]]],
    ["one that moved to another phase, and one that came from another", [commit("a1", ["Spec-Task: 2.7", "Spec-Task: 1.9"])], [["2.7", "a1"], ["1.9", "a1"]]],
    ["a merge and somebody else's commit say nothing", [commit("m1", [], "Merge branch 'main'"), commit("x1")], []],
  ];
  test.each(rows)("%s", (_, commits, tasks) => {
    expect(report(commits)).toMatchObject({ tasks: tasks.map(([id, sha]) => ({ id, sha })), state: { kind: "working" }, problems: [] });
  });
});

test("a malformed or stale acknowledgment never erases earlier evidence", () => {
  const cloud = { branch: "work", base: "base", lastNumber: 3, boundaries: { 1: "s0", 2: "s0", 3: "later" } };
  const wrong = ["0", "9007199254740992", "9", "3"];
  const report = readReport([start, commit("ack", ["Spec-Ack: 2", ...wrong.map(n => "Spec-Ack: " + n)]), commit("later")], { phase: "2", phases, cloud, answered: { sha: "s0", number: 1 } });
  expect(report.acknowledged).toBe(2);
  expect(report.answerConfirmed).toBeTrue();
  expect(report.problems).toHaveLength(wrong.length);
});

describe("parked", () => {
  const parked = commit("p1", ["Spec-State: parked", "Spec-Ack: 2"], "Keep the old template?\n\nRecommended: yes");
  const waiting = { kind: "parked", question: "Keep the old template?\n\nRecommended: yes", sha: "p1" };
  const answered = { sha: "p1", number: 4 };
  const merge = commit("m1", ["Spec-Ack: 4"]);
  const rows: [string, CloudCommit[], { sha: string; number: number } | undefined, object][] = [
    ["waits with its question", [parked], undefined, waiting],
    ["the answer was sent, nothing confirms it", [parked, commit("a1")], answered, waiting],
    ["another message was confirmed", [parked, commit("a1", ["Spec-Ack: 3"])], answered, waiting],
    ["nobody answered yet, whatever is confirmed", [parked, merge], undefined, waiting],
    ["a merge confirms the answer", [parked, merge], answered, { kind: "working" }],
    ["the next question is a new one", [parked, commit("p2", ["Spec-State: parked", "Spec-Ack: 4"], "And the new one?")], answered, { kind: "parked", question: "And the new one?", sha: "p2" }],
    ["without a body the subject is the question", [commit("p3", ["Spec-State: parked"])], undefined, { kind: "parked", question: "work p3", sha: "p3" }],
    ["a done that holds ends it", [parked, ...both, commit("d1", ["Spec-State: done"], "verify: passed")], undefined, { kind: "done", checks: "verify: passed", sha: "d1" }],
  ];
  test.each(rows)("%s", (_, commits, answer, state) => {
    expect(report(commits, answer).state).toEqual(state as never);
  });
});

describe("done", () => {
  const done = commit("d1", ["Spec-State: done", "Co-Authored-By: Claude <c@example.com>"], "verify: passed\nTests: 12 pass");

  test("counts at the tip with every open task named, and leaves approvals out", () => {
    expect(report([...both, done])).toMatchObject({ state: { kind: "done", checks: "verify: passed\nTests: 12 pass", sha: "d1" }, problems: [] });
  });

  test("a commit after it takes it back without a problem", () => {
    expect(report([...both, done, commit("m1")])).toMatchObject({ state: { kind: "working" }, problems: [] });
  });

  test("too early or without results it is a problem that names what is missing", () => {
    const early = report([commit("a1", ["Spec-Task: 2.1"]), done]);
    expect(early.state).toEqual({ kind: "working" });
    expect(early.problems).toEqual([expect.stringContaining("2.2")]);
    expect(early.problems[0]).not.toContain("2.3");
    const bare = report([...both, commit("d2", ["Spec-State: done"])]);
    expect(bare).toMatchObject({ state: { kind: "working" }, problems: [expect.stringContaining("results")] });
  });
});

describe("problems", () => {
  const rows: [string, CloudCommit, string][] = [
    ["a task of another phase", commit("a1", ["Spec-Task: 4.1"]), "4.1"],
    ["a task nobody knows", commit("a1", ["Spec-Task: 2.99"]), "2.99"],
    ["an approval", commit("a1", ["Spec-Task: 2.3"]), "2.3"],
    ["a note outside the last paragraph", commit("a1", ["Co-Authored-By: Claude <c@example.com>"], "Spec-Task: 2.1"), "Spec-Task: 2.1"],
    ["a note nobody reads", commit("a1", [], "Spec-Status: parked"), "Spec-Status"],
    ["a state nobody knows", commit("a1", ["Spec-State: finished"]), "finished"],
    ["a number that is none", commit("a1", ["Spec-Ack: two"]), "two"],
  ];
  test.each(rows)("%s is told and ticks nothing", (_, wrong, named) => {
    expect(report([wrong])).toMatchObject({ tasks: [], state: { kind: "working" }, acknowledged: 0, problems: [expect.stringContaining(named)] });
  });

  test("a misplaced note is settled once a later commit says it properly", () => {
    const misplaced = commit("a1", [], "Spec-Task: 2.1\n\nMore words.");
    expect(report([misplaced, commit("a2", ["Spec-Task: 2.1"])])).toMatchObject({ tasks: [{ id: "2.1", sha: "a2" }], problems: [] });
    expect(report([commit("a0", ["Spec-Task: 2.1"]), misplaced]).problems).toHaveLength(1);
  });

  test("a branch that doesn't begin with the worker's own start may hide its work", () => {
    const at = { phase: "2", phases };
    expect(readReport([commit("x1"), commit("m1")], at).problems).toEqual([expect.stringContaining("Spec-Session")]);
    expect(readReport([commit("s0", ["Spec-Session:"])], at).problems).toEqual([]);
    expect(readReport([], at)).toEqual({ tasks: [], state: { kind: "working" }, acknowledged: 0, problems: [] });
  });
});

test("the session, the newest confirmed message and the last words", () => {
  expect(report([commit("a1", ["Spec-Ack: 3"], "Half of the reader is done."), commit("a2", ["Spec-Ack: 2"])]))
    .toMatchObject({ session: "session_01", acknowledged: 3, lastBody: "Half of the reader is done." });
});

describe("setup and checks", () => {
  const cloud = { branch: "work", base: "base" }, saw = (sha: string, text: string, ...notes: string[]) => commit(sha, notes, text);
  const read = (commits: CloudCommit[], work: "check" | "code" | "unsaved" = "check") => readReport([start, ...commits], { phase: "2", phases, cloud, ...(work !== "unsaved" && { work }) });
  const march = saw("a1", "The page shows March.", "Spec-Evidence: 2.1"), april = saw("a2", "It shows April now.", "Spec-Evidence: 2.1");

  test("the newest commit that names a task says what was seen, and all of them named is done", () => {
    expect(read([march, april])).toMatchObject({ tasks: [{ id: "2.1", sha: "a2", saw: "It shows April now." }], problems: [] });
    const both = read([march, saw("a3", "The import ran.", "Spec-Evidence: 2.2", "Spec-State: done")]);
    expect(both).toMatchObject({ tasks: [{ id: "2.1" }, { id: "2.2", saw: "The import ran." }], state: { kind: "done" }, problems: [] });
  });

  const wrong: [string, CloudCommit, string][] = [
    ["a commit without text", saw("w1", "", "Spec-Evidence: 2.1"), "2.1"],
    ["two tasks in one note", saw("w1", "Both work.", "Spec-Evidence: 2.1, 2.2"), "one task"],
    ["two notes in one commit", saw("w1", "Both work.", "Spec-Evidence: 2.1", "Spec-Evidence: 2.2"), "one task"],
    ["words in the note", saw("w1", "It works.", "Spec-Evidence: 2.1 shows March"), "one task"],
    ["a question", saw("w1", "Which page?", "Spec-Evidence: 2.1", "Spec-State: parked"), "question"],
    ["the note for code", saw("w1", "It works.", "Spec-Task: 2.1"), "Spec-Evidence"],
    ["a task that moved to another phase", saw("w1", "It works.", "Spec-Evidence: 2.7"), "2.7"],
    ["an approval", saw("w1", "It works.", "Spec-Evidence: 2.3"), "2.3"],
  ];
  test.each(wrong)("%s closes nothing and says what to write", (_, one, named) => {
    const { tasks, problems } = read([one]);
    expect(tasks).toEqual([]);
    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) expect(problem).toContain(named);
  });

  test("a later note that counts settles a mistake about the same task only", () => {
    const [bare, words] = [wrong[0]![1], wrong[3]![1]];
    expect(read([bare, words, march]).problems).toEqual([]);
    expect(read([bare, saw("a3", "The import ran.", "Spec-Evidence: 2.2")]).problems).toHaveLength(1);
    expect(read([march, bare])).toMatchObject({ tasks: [{ id: "2.1", sha: "a1" }], problems: [expect.stringContaining("2.1")] });
  });

  test("a task that is done is no news, wherever it is now", () => {
    expect(read([saw("a1", "It works.", "Spec-Evidence: 1.9")]).problems).toEqual([]);
  });

  test("code is never closed with what was seen, also when nobody saved the kind", () => {
    for (const work of ["code", "unsaved"] as const) expect(read([march], work)).toMatchObject({ tasks: [], problems: [expect.stringContaining("Spec-Task")] });
  });

  test("only what was pushed after its work was last brought home is new", () => {
    const at = { phase: "2", phases, work: "check" as const, cloud: { ...cloud, carried: "a1" } };
    expect(readReport([start, march], at).tasks[0]?.isNew).toBeFalsy();
    expect(readReport([start, march, april], at).tasks[0]?.isNew).toBeTrue();
  });
});
