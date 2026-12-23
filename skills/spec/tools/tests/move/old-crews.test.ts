import { expect, test } from "bun:test";
import { crewsInFiles, type OldFiles } from "../../crew/move/old-crews";
import { settled, type Judged } from "../../crew/move/settle";
import type { Worker } from "../../crew/rules/crews";
import { hubFolder } from "../hub-fixture";
import { calmDown } from "../simulator/calm";
import { wrongNow } from "../simulator/checks";
import { computer } from "../simulator/computer";
import { crewsInHub } from "../simulator/crews-in-hub";
import type { Session } from "../simulator/fake-hosts";
import { claudeRow, closedFile, codexRow, codexStart, oldFiles, pickupFile, reservation, runNote } from "./old-crew-files";

const AT = Date.parse("2026-12-23T10:00:00Z");
const WHOLE = "/crm/.git", OTHER = "/plugin/.git";
const running: Judged = { liveness: { kind: "running" } };
const gone: Judged = { liveness: { kind: "ended", proof: "process-gone" }, closing: { ownCommits: 2, doneTasks: ["2.1"] } };
const silent: Judged = { liveness: { kind: "unknown", reason: "its host didn't answer" } };

const crewsOf = (...clones: OldFiles[]) => clones.map(crewsInFiles);
const only = (rows: readonly Worker[], work: Partial<Worker>) => rows.filter((row) => Object.entries(work).every(([field, value]) => Reflect.get(row, field) === value));

test("crews of two projects go on from their old files, whatever state those were in, and every phase gets done", async () => {
  using home = hubFolder();
  const row = (spec: string, id: string, launchKey: string, rest: object = {}) => reservation(spec === "alpha" ? WHOLE : OTHER, { spec, id, launchKey, run: `run-${spec}.md`, ...rest });
  const twice = row("alpha", "2", "closed-twice", { cwd: "/trees/alpha-B", dispatchedAt: "2026-12-23T01:00:00-08:00" });
  const alpha = oldFiles(WHOLE, [
    // It says no time, and another row names the same folder.
    claudeRow(row("alpha", "1", "k1", { cwd: "/trees/alpha-A" }), "aaaaaaaa-1"),
    claudeRow(row("alpha", "6", "k6", { cwd: "/trees/alpha-A", dispatchedAt: "2026-12-22T23:00:00-08:00" }), "bbbbbbbb-1"),
    claudeRow(twice, "cccccccc-1"),
    codexStart(row("alpha", "3", "k3", { host: "codex", cwd: "/trees/alpha-C", dispatchedAt: "2026-12-23T01:10:00-08:00" }), "t3", "d3"),
  ], {
    "run-alpha.md": runNote({ spec: "alpha", overseer: "o1", launched: ["- cccccccc · alpha execute 2 · 2026-12-23T01:00:05-08:00"] }),
    ...Object.fromEntries([closedFile(twice, "cccccccc-1", { at: "2026-12-23T01:30:00-08:00", ownCommits: 1, doneTasks: ["2.1"] })]),
  }, AT);
  const beta = oldFiles(OTHER, [codexRow(row("beta", "1", "b1", { host: "codex", cwd: "/trees/beta-A" }), "t1", "turn-1")], {
    // Its reservation is gone, and nobody ever took its line away.
    "run-beta.md": runNote({ spec: "beta", overseer: "o2", launched: ["- dddddddd · beta execute 2 · 2026-12-20T01:00:00-08:00"], stoodDown: ["- beta 3 · tree /trees/beta-C · told to stop before it claimed the phase"] }),
  }, AT);
  const judged = new Map([["k1", running], ["k6", silent], ["b1", running]]);
  const [first, second] = crewsOf(alpha, beta);
  const ofAlpha = settled(first!.workers, judged, [], AT);
  const workers = [...ofAlpha, ...settled(second!.workers, judged, ofAlpha, AT)];

  expect(only(workers, { id: "closed-twice" })).toMatchObject([{ state: "ended", closing: { ownCommits: 1 } }]);
  expect(only(workers, { spec: "alpha", target: "2" })).toHaveLength(1);
  expect(only(workers, { id: "k6" })).toMatchObject([{ state: "ended", astray: true }]);

  const world = computer(crewsInHub(home.open()), { runs: [...first!.runs, ...second!.runs], workers });
  const session = (id: string, host: Session["host"], title: string, cwd: string, life: Session["life"], thread?: string): Session =>
    ({ id, host, title, cwd, life, told: [], turns: 1, createdAt: AT, changedAt: AT, ...(thread && { thread }) });
  world.hosts.sessions.push(session("aaaaaaaa-1", "claude", "alpha execute 1", "/trees/alpha-A", "working"), session("bbbbbbbb-1", "claude", "alpha execute 6", "/trees/alpha-A", "died"),
    session("codex-t1", "codex", "beta execute 1", "/trees/beta-A", "working", "t1"));
  expect(wrongNow(world)).toEqual([]);
  expect(await calmDown(world)).toEqual([]);
});

test("a worker keeps what later steps ask for: its folder, its start, its claim, an open message and what proves its end", () => {
  const plain = reservation(WHOLE, { launchKey: "k1", run: "run-alpha.md", spec: "alpha", id: "1", dispatchedAt: "2026-12-23T01:00:00-08:00", checkout: { progress: "p", hold: true } });
  const codex = reservation(WHOLE, { launchKey: "k2", run: "run-alpha.md", spec: "alpha", id: "A", kind: "babysit", host: "codex", dispatchedAt: "2026-12-23T01:05:00-08:00", checkout: { shutdown: "e".repeat(64), review: "relaunched for review 7 · #12 · alpha A" } });
  const attempt = { resume: false, turns: "t", boundary: "b", input: "i", accepted: "turn-2" };
  const { workers } = crewsInFiles(oldFiles(WHOLE, [claudeRow(plain, "aaaaaaaa-1"), codexRow(codex, "t2", "turn-1")], {
    "run-alpha.md": runNote({ spec: "alpha", overseer: "o1" }), [pickupFile(plain)]: "entered", [pickupFile(plain, ".claim")]: "", [pickupFile(plain, ".message")]: "observed " + "0".repeat(64),
    [pickupFile(codex, ".message")]: JSON.stringify({ attempt: { ...attempt, owner: "o", sender: {} }, checksum: "x" }),
  }, AT));
  const madeAt = Date.parse("2026-12-23T01:00:00-08:00");
  expect(workers.map(({ worker }) => worker)).toMatchObject([
    { id: "k1", state: "started", session: "aaaaaaaa-1", title: "alpha execute 1", cwd: "/trees/alpha-1", branch: "feat/alpha", madeAt, sentAt: madeAt, enteredAt: madeAt, claimedAt: madeAt, launch: { head: "c".repeat(40), progress: "p", hold: true, person: "anton" } },
    { id: "k2", state: "started", session: "codex-t2", thread: "t2", turn: "turn-1", title: "alpha babysit A", shutdown: "e".repeat(64), message: attempt, launch: { review: "relaunched for review 7 · #12 · alpha A" } },
  ]);
  expect(workers[0]!.worker.message).toBeUndefined();
});

test("the run note brings the crew, its questions and what a person decided about a phase", () => {
  const files = { "run-alpha.md": runNote({
    spec: "alpha", overseer: "o1", state: "stood-down", more: ["controller-revision: handoff-9e414412"],
    questions: ['- [q2] alpha 4 · asked 2026-12-22T10:00:00Z · "Ship it?" · recommend yes', "  - answer 2026-12-22T11:00:00Z (anton): \"yes\"", "Anything written by hand.", '- [q1] alpha 3 · asked 2026-12-22T09:00:00Z · "Which one?"'],
    stoodDown: ["- alpha 3 · tree /trees/alpha-C · told to stop before it claimed the phase", "- No phase in flight."],
    log: ["- 2026-12-22T23:09:50-08:00 launched 5fa8b08e · alpha babysit A · relaunched for review 7 · #12 · alpha A"],
    rest: "## Continue phase\nalpha execute 4\n",
  }), "run-beta.md": runNote({ spec: "beta", overseer: "o2", state: "finished", log: ["- 2026-12-23T01:02:03Z finished"] }), "run-broken.md": "no frontmatter here" };
  const { runs, workers, questions, unread } = crewsInFiles(oldFiles(WHOLE, [], files, AT));
  expect(runs).toMatchObject([
    { spec: "alpha", state: "paused", runner: "anton", workers: 3, babysitters: 2, commonDir: WHOLE },
    { spec: "beta", state: "finished", overseer: "o2", finishedAt: Date.parse("2026-12-23T01:02:03Z") }]);
  expect(runs[0]!.overseer).toBeUndefined();
  expect(questions).toMatchObject([
    { number: 1, spec: "alpha", phase: "4", text: '"Ship it?" · recommend yes', answer: '(anton): "yes"' }, { number: 2, phase: "3", text: '"Which one?"', askedAt: Date.parse("2026-12-22T09:00:00Z") }]);
  expect(workers.map(({ worker }) => worker)).toMatchObject([
    { kind: "babysit", target: "A", state: "ended", launch: { review: "relaunched for review 7 · #12 · alpha A" } }, { target: "4", state: "ended" }, { target: "3", state: "ended", closing: { stoodDown: true } }]);
  expect(unread).toEqual(["1 line under Questions in run-alpha.md", "run-broken.md"]);
});

test("a row nobody can read is named and stops no other", () => {
  const good = claudeRow(reservation(WHOLE, { launchKey: "k1", run: "independent/f4674603-b033-4b1a-80a8-91358a34daf1", spec: "alpha", id: "1" }), "aaaaaaaa-1");
  const { workers, unread } = crewsInFiles(oldFiles(WHOLE, [{ state: "owned" }, good, null], { "briefs/launch-released-x.json": "{" }, AT));
  expect(workers).toMatchObject([{ worker: { id: "k1", state: "started" }, from: "reservation" }]);
  expect(workers[0]!.worker.run).toBeUndefined();
  expect(unread).toEqual(["briefs/launch-released-x.json", "worker 1 in reservations.json", "worker 3 in reservations.json"]);
  expect(crewsInFiles(oldFiles(WHOLE, [], { "reservations.json": "not json" }, AT)).unread).toEqual(["reservations.json"]);
});

test("a place goes to who may still run, to six at most, and to nobody who only stood in a run note", () => {
  const rows = Array.from({ length: 8 }, (_, i) => claudeRow(reservation(WHOLE, { launchKey: "k" + i, run: "run-alpha.md", spec: "alpha", id: String(i), dispatchedAt: "2026-12-23T01:00:00-08:00" }), `${i}aaaaaaa-1`));
  const files = { "run-alpha.md": runNote({ spec: "alpha", overseer: "o1", launched: ["- eeeeeeee · alpha execute 9 · 2026-12-20T01:00:00-08:00", "- ffffffff · alpha babysit default · 2026-12-20T01:00:00-08:00"] }) };
  const { workers } = crewsInFiles(oldFiles(WHOLE, rows, files, AT));
  const sitter = workers.find(({ worker }) => worker.kind === "babysit")!.worker.id;
  const saved = settled(workers, new Map([["k0", gone], ["k7", running], [sitter, running]]), [], AT);
  const states = Object.fromEntries(saved.map(({ target, state, slot }) => [target, [state, slot]]));
  expect(states).toEqual({ 0: ["ended", undefined], 1: ["started", 2], 2: ["started", 3], 3: ["started", 4], 4: ["started", 5], 5: ["started", 6], 6: ["started", undefined], 7: ["started", 1], 9: ["ended", undefined], default: ["started", undefined] });
  expect(only(saved, { target: "0" })).toMatchObject([{ closing: { ownCommits: 2, doneTasks: ["2.1"] }, leftAt: AT }]);
});
