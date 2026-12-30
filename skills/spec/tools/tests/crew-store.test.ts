import { expect, test } from "bun:test";
import { claimOfRow, holderOfRow, type ClaimRow } from "../claims/claim-row";
import { takeHere } from "../claims/claim-store";
import { workerRow } from "../crew/actions/worker-row";
import { crewStore, holdForRelease, readCrews } from "../crew/crew-store";
import type { Crews, CrewRun, Worker } from "../crew/rules/crews";
import { ask, answer, notesOf, questionsOf, remember } from "../crew/run-notes";
import { bookkeeping, change } from "../hub/change";
import { eventsAfter } from "../hub/events";
import { hubFolder, valueOf } from "./hub-fixture";

const run: CrewRun = {
  id: "r1", project: "crm", commonDir: "/crm/.git", spec: "tags", overseer: "o1", runner: "anton", state: "running", workers: 3, babysitters: 2, startedAt: 1,
};
const worker: Worker = {
  id: "w1", project: "crm", run: "r1", host: "codex", kind: "execute", spec: "tags", target: "2", title: "tags execute 2", madeAt: 5, state: "ended",
  cwd: "/trees/tags", branch: "feat/tags", launch: { head: "c0ffee", hold: true, person: "anton" }, sender: "p1", sentAt: 6, thread: "t1", digest: "d1",
  session: "codex-t1", turn: "turn1", enteredAt: 7, claimedAt: 8, shutdown: "s1", leftAt: 9, leftWhy: "it finished", closing: { ownCommits: 2, doneTasks: ["2.1"] }, astray: true,
  cloud: { branch: "cloud/tags-2-1a2b3c4d", session: "session_01" },
};
const added = (given: Partial<Pick<Crews, "runs" | "workers">>) => (crews: Crews) => ({ ok: true, value: { ...crews, ...given } } as const);

function opened(home: ReturnType<typeof hubFolder>, workers: Worker[] = [worker]) {
  const hub = home.open();
  const store = crewStore(hub);
  valueOf(store.change(added({ runs: [run], workers })));
  return { hub, store };
}

test("every field of a crew and a worker comes back as it was saved, and one without a value is not there", () => {
  using home = hubFolder();
  const { store } = opened(home, [worker, { ...worker, id: "w2", target: "3", state: "started", slot: 4, message: { resume: false, turns: "a", boundary: "b", input: "c" }, madeAt: 4 }]);
  const { runs, workers } = store.read();
  expect(runs).toEqual([run]);
  expect(Object.keys(runs[0]!)).not.toContain("finishedAt");
  // The one that was made first comes first, whatever order they were saved in.
  expect(workers.map(({ id }) => id)).toEqual(["w2", "w1"]);
  expect(workers[1]).toStrictEqual(worker);
});

test("the rows are read again only after somebody changed the hub, whoever it was and also when it came to nothing", () => {
  using home = hubFolder();
  const { hub, store } = opened(home);
  const branch = () => store.read().workers[0]!.branch, rows = store.read().workers;
  expect(store.read().workers).toBe(rows);
  home.raw((db) => db.run("UPDATE workers SET branch = 'by another process'"));
  expect(branch()).toBe("by another process");
  const save = (name: string) => store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((row) => ({ ...row, branch: name })) } }));
  valueOf(save("by this one"));
  expect(branch()).toBe("by this one");
  const undone = change(hub, (db) => {
    db.run("UPDATE workers SET branch = 'undone'");
    return { ok: false, reason: readCrews(db, 0).workers[0]!.branch! };
  });
  expect(undone).toEqual({ ok: false, reason: "undone" });
  expect(branch()).toBe("by this one");
});

test("a save touches only what changed, so what a newer plugin keeps in the same row stays", () => {
  using home = hubFolder();
  const { store } = opened(home);
  home.raw((db) => db.run("ALTER TABLE workers ADD COLUMN mood TEXT DEFAULT 'fine'"));
  home.raw((db) => db.run("UPDATE workers SET mood = 'great', branch = 'moved meanwhile'"));
  valueOf(store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((row) => ({ ...row, leftWhy: "seen again" })) } })));
  expect(home.raw((db) => db.query("SELECT mood, branch, left_why FROM workers").get())).toEqual({ mood: "great", branch: "moved meanwhile", left_why: "seen again" });
});

test("a start is news once it runs or came to nothing, not while it is on its way", () => {
  using home = hubFolder();
  const { hub, store } = opened(home, []);
  const from = valueOf(eventsAfter(hub, { hub: hub.id, seq: 0 })).next;
  const { leftAt: _, leftWhy: __, closing: ___, astray: ____, ...live } = worker;
  for (const row of [{ ...live, state: "starting" }, { ...live, state: "uncertain" }, { ...live, state: "started" }, { ...live, state: "started", claimedAt: 99 }, worker] as const)
    valueOf(store.change(added({ workers: [row] })));
  const news = valueOf(eventsAfter(hub, from)).events.map(({ kind, spec, phase }) => ({ kind, spec, phase }));
  expect(news).toEqual([{ kind: "worker-started", spec: "tags", phase: "2" }, { kind: "crew-changed", spec: "tags", phase: "2" }]);
});

test("the store saves no claims, and a clone has one open crew per spec", () => {
  using home = hubFolder();
  const { store } = opened(home);
  expect(() => store.change((crews) => ({ ok: true, value: { ...crews, claims: [] } }))).toThrow("doesn't save claims");
  const second = { ...run, id: "r2", startedAt: 2 };
  expect(() => store.change(added({ runs: [run, second] }))).toThrow("UNIQUE");
  valueOf(store.change(added({ runs: [{ ...run, state: "finished", finishedAt: 3 }, second] })));
  expect(store.read().runs.map(({ id, state }) => [id, state])).toEqual([["r1", "finished"], ["r2", "running"]]);
});

test("an overseer that was replaced saves no note and no question", () => {
  using home = hubFolder();
  const { hub, store } = opened(home);
  valueOf(remember(hub, "o1", "r1", { seen: "the board", plan: "v3" }));
  expect(valueOf(ask(hub, "o1", "r1", { spec: "tags", phase: "2", text: "Merge it?" }, 10))).toBe(1);
  valueOf(store.change(added({ runs: [{ ...run, overseer: "o2" }] })));
  expect(remember(hub, "o1", "r1", { seen: "an older board" }).ok).toBe(false);
  expect(ask(hub, "o1", "r1", { text: "Again?" }, 11).ok).toBe(false);
  valueOf(remember(hub, "o2", "r1", { told: "one question" }));
  expect(valueOf(notesOf(hub, "r1"))).toEqual({ seen: "the board", told: "one question", plan: "v3" });
  valueOf(answer(hub, "o2", "r1", 1, "Yes", 12));
  expect(answer(hub, "o2", "r1", 1, "No", 13)).toEqual({ ok: false, reason: "question 1 is not open" });
  expect(valueOf(questionsOf(hub, "r1"))).toEqual([{ number: 1, spec: "tags", phase: "2", text: "Merge it?", askedAt: 10, answer: "Yes", answeredAt: 12 }]);
});

test("a claim is given back or its worker comes back, never both, and a release that died holds nothing for good", () => {
  using home = hubFolder();
  const hub = home.open();
  const claim: ClaimRow = { project: "crm", spec: "tags", phase: "2", session: "codex-t1", person: "anton", machine: "mac", cwd: "/trees/tags", takenAt: "" };
  let now = 1000;
  valueOf(takeHere(hub, "crm", { claim: claimOfRow(claim), holder: holderOfRow(claim), sha: "", body: "" }, () => true));
  const store = crewStore(hub, () => now);
  const { astray: _, ...left } = worker;
  valueOf(store.change(added({ runs: [run], workers: [left] })));
  const { leftAt: __, leftWhy: ___, closing: ____, ...place } = left;
  const wakes = () => workerRow(store, "o1", "w1").save(left, { ...place, state: "uncertain", slot: 1 });
  const lease = valueOf(holdForRelease(hub, claim, "me", now));
  expect(holdForRelease(hub, claim, "you", now)).toEqual({ ok: false, reason: "somebody releases it already" });
  expect(wakes()).toContain("is being released");
  valueOf(bookkeeping.giveBackLease(hub, lease));
  valueOf(holdForRelease(hub, claim, "one that dies", now));
  now += 46_000;
  expect(wakes()).toBeUndefined();
  expect(holdForRelease(hub, claim, "me", now)).toEqual({ ok: false, reason: "its worker has its place again" });
});
