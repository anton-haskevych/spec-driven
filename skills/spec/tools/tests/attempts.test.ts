import { expect, test } from "bun:test";
import type { WorkKind } from "../core/work-kind";
import { attemptsWithoutProgress, type Attempt } from "../crew/attempts";
import { endedWorkers } from "../crew/closed-work";
import { foundInPlan, foundOnBoard } from "../crew/finished-work";
import { wasBegunBefore, type Closing, type Worker } from "../crew/rules/crews";
import { FILES_ONLY } from "../plan/read-plans";
import { phaseDoc, questionDoc, task } from "./record-factories";
import { createTree, JOINED_STUB } from "./tree";

const idle: Closing = { ownCommits: 0, doneTasks: [] };
const committed: Closing = { ...idle, ownCommits: 1 };
const unread: Closing = { doneTasks: ["1.9"] };
const attempt = (closing: Closing): Closing => ({ ...idle, ...closing });

// Newest first, as a tick reads them.
test.each([
  ["never tried", [], 0],
  ["a startup merge or a note only", [idle], 1],
  ["two in a row", [idle, idle], 2],
  ["a commit in the newest", [committed, idle, idle], 0],
  ["progress, then nothing", [idle, committed, idle], 1],
  ["a tick without a commit", [attempt({ doneTasks: ["1.1", "1.2"] }), attempt({ doneTasks: ["1.1"] })], 0],
  ["the same done tasks again", [attempt({ doneTasks: ["1.1"] }), attempt({ ownCommits: 1, doneTasks: ["1.1"] })], 1],
  ["one that cannot be read neither counts nor resets", [idle, unread, idle], 2],
] as const)("%s", (_, attempts, expected) => {
  expect(attemptsWithoutProgress(attempts.map((closing) => ({ closing })))).toBe(expected);
});

const tried = (work: WorkKind, closing: Closing): Attempt => ({ launch: { work }, closing });
const setup = (closing: Closing) => tried("setup", closing);
const nothing = setup({ ownCommits: 0, doneTasks: ["1.1"], doneSinceLaunch: [] });

test.each<[string, Attempt[], number]>([
  ["a task that was done before the first try", [nothing], 1],
  ["a saved note", [setup({ ownCommits: 1, doneTasks: [], doneSinceLaunch: [] }), nothing], 2],
  ["a task finished since the launch, also when its commits can't be read", [setup({ doneTasks: ["1.1", "1.2"], doneSinceLaunch: ["1.2"] }), nothing], 0],
  ["commits that can't be read", [setup({ doneTasks: [], doneSinceLaunch: [] }), nothing], 2],
  ["tasks that can't be read", [setup({ ownCommits: 3 }), nothing], 2],
  ["a plan in files, where a commit can be the note", [setup({ ownCommits: 1, doneTasks: ["1.1"] }), setup({ ownCommits: 1, doneTasks: ["1.1"] })], 1],
  ["one that was woken again and did nothing more", [setup({ doneTasks: ["1.1"], doneSinceLaunch: ["1.1"] }), nothing, nothing], 3],
  ["one that asked", [nothing, setup({ doneTasks: [], doneSinceLaunch: [], asked: true }), nothing], 2],
  ["one that finished a task and asked about the next", [nothing, setup({ doneTasks: ["1.1"], doneSinceLaunch: ["1.1"], asked: true }), setup({ doneTasks: [], doneSinceLaunch: [] })], 1],
  ["code whose commits can't be read, as before the kinds", [tried("code", { doneTasks: [] }), nothing], 1],
  ["a check like setup", [tried("check", { ownCommits: 1, doneTasks: [], doneSinceLaunch: [] })], 1],
])("without code · %s", (_, attempts, expected) => {
  expect(attemptsWithoutProgress(attempts)).toBe(expected);
});

test("what the board says of a worker's phase goes by the time of its launch", () => {
  const madeAt = Date.parse("2026-12-30T10:00:00Z");
  const done = (id: string, doneAt?: string) => task({ id, done: true, ...(doneAt && { doneAt }) });
  const plan = { phases: [phaseDoc({ id: "9", tasks: [done("9.1", "2026-12-30T01:59:00-08:00"), done("9.2", "2026-12-30T02:00:00-08:00"), done("9.3"), task({ id: "9.4" })] })],
    questions: [questionDoc({ about: "tags#9", askedAt: "2026-12-30T09:00:00Z" })] };
  expect(foundOnBoard(plan, "9", madeAt)).toEqual({ doneTasks: ["9.1", "9.2", "9.3"], doneSinceLaunch: ["9.2"] });
  expect(foundOnBoard({ ...plan, questions: [questionDoc({ about: "tags#9:9.4", askedAt: "2026-12-30T10:01:00Z" })] }, "9", madeAt)?.asked).toBe(true);
  expect(foundOnBoard(plan, "8", madeAt)).toBeUndefined();
});

test("a board that can't be read is no plan in files", () => {
  const files = createTree();
  try {
    const worker = { kind: "execute", spec: "tags", target: "1", madeAt: 0 } as const, phase = { "phases/phase-1.md": "- [x] one\n" };
    files.spec("tags", { ...phase, "progress.md": "- [ ] Phase 1 — One → `phases/phase-1.md`\n" });
    expect(foundInPlan(FILES_ONLY, files.root, worker)).toEqual({ doneTasks: ["1.1"] });
    files.write("docs/specs/tags/in-flight/phase-1.md", "## Needs you\n\n- Parked 2026-12-30T10:00:00Z: Was the email sent?\n");
    expect(foundInPlan(FILES_ONLY, files.root, worker)?.asked).toBe(true);
    expect(foundInPlan(FILES_ONLY, files.root, { ...worker, madeAt: Date.parse("2026-12-30T10:00:01Z") })?.asked).toBeUndefined();
    files.write("docs/specs/tags/progress.md", JOINED_STUB + "- [ ] Phase 1 — One → `phases/phase-1.md`\n");
    expect(foundInPlan(FILES_ONLY, files.root, worker)).toBeUndefined();
  } finally { files.cleanup(); }
});

test("a session counts as somebody before, unless it never began", () => {
  const next: Worker = { id: "next", project: "p", host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: 0, state: "starting" };
  const after = (more: Partial<Worker>) => wasBegunBefore({ workers: [{ ...next, id: "before", ...more }, next] }, next);
  expect([after({ state: "ended", closing: {} }), after({ state: "released" })]).toEqual([true, true]);
  const cloud = { branch: "cloud/tags-1" };
  expect(after({ state: "ended", cloud, closing: { stoodDown: true } }), "one in the cloud is told to stop while it works").toBe(true);
  expect(after({ state: "ended", cloud, closing: { stoodDown: true, declined: { home: "/h" } } })).toBe(false);
  expect([after({ state: "withdrawn" }), after({ state: "ended", closing: { stoodDown: true } }), after({ state: "ended", target: "2" })]).toEqual([false, false, false]);
});

test("only the sessions of this phase's own ended workers in that folder count as its ended workers", () => {
  const worker = (session: string, more: Partial<Worker> = {}): Worker => ({ id: session, project: "p", host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 0, state: "ended", cwd: "/lane", session, closing: idle, ...more });
  const workers = [worker("aaaaaaaa-1"), worker("codex-thread-1", { host: "codex" }), worker("bbbbbbbb-1", { cwd: "/elsewhere" }), worker("cccccccc-1", { target: "2" }), worker("dddddddd-1", { state: "started" })];
  const ended = endedWorkers({ ok: true, value: workers }, { spec: "alpha", phase: "1" }, "/lane");
  expect(["aaaaaaaa-1", "codex-thread-1", "bbbbbbbb-1", "cccccccc-1", "dddddddd-1", "a-person"].filter(ended)).toEqual(["aaaaaaaa-1", "codex-thread-1"]);
});
