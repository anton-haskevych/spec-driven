import { afterEach, expect, test } from "bun:test";
import { cloudPorts } from "../commands/crew/cloud-ports";
import { workerWorld } from "../commands/crew/worker-observation";
import type { WorkKind } from "../core/work-kind";
import { carryAll } from "../crew/actions/carry-cloud";
import { evidenceLine } from "../crew/rules/cloud-evidence";
import type { CloudCommit } from "../crew/rules/cloud-report";
import { unsaidIn } from "../crew/run-notes";
import { workerPorts } from "../crew/worker-ports";
import { taskCommit } from "../plan/docs/task-evidence";
import { phaseDocPath } from "../plan/kinds";
import { pushedCommit } from "../plan/ops/tick";
import { inCloud } from "./cloud-in-hub";
import { seedRecord } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { phaseDoc, task } from "./record-factories";

// What a cloud worker saw, from its commits to the board. The board is the real one on a fake record. Only Git is left out.

let cleanup = () => {};
afterEach(() => cleanup());

const DONE = ["Spec-State: done"];
const says = (sha: string, text: string, ...notes: string[]): CloudCommit =>
  ({ sha, subject: sha, body: [text, notes.join("\n")].join("\n\n"), notes: notes.map((note) => ({ name: note.split(": ")[0]!, value: note.split(": ")[1]! })) });
const START = says("a000000", "", "Spec-Session: session_01"), MARCH = says("a111111", "The page shows\nMarch.", "Spec-Evidence: 1.1");

async function checking() {
  const f = await inCloud({ carried: undefined });
  cleanup = f.cleanup;
  const { crews, deps, record } = f, { id: run, overseer } = f.runs()[0]!, by = overseer!, events: string[] = [];
  const board = (work: WorkKind, ...tasks: string[]) => seedRecord(record, { [phaseDocPath("alpha", "1")]: phaseDoc({ work, code: work === "code", tasks: tasks.map((id) => task({ id })) }) });
  const row = (change: Partial<ReturnType<typeof f.row>>) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((each) => each.id === f.row().id ? { ...each, ...change } : each) } })));
  board("check", "1.1", "1.2");
  row({ launch: { work: "check" } });
  const ports = cloudPorts({ crews, deps, run, by }, { ...workerPorts(workerWorld(crews, deps)), me: by });
  const commits: CloudCommit[] = [START];
  Object.assign(ports, {
    readBranches: async () => new Map([[f.row().id, { ok: true, value: { tip: commits.at(-1)!.sha, commits } }]]),
    land: async (_: unknown, tip: string) => { events.push(`land ${tip}`); return { kind: "done" }; },
    deliver: async (_: unknown, tip: string) => { events.push(`deliver ${tip}`); return { kind: "done" }; },
    sendSaved: async () => undefined, measure: async () => ({}), removeBranch: async () => ({ ok: true, value: undefined }),
  } satisfies Partial<typeof ports>);
  return {
    f, ports, commits, events, board, row,
    evidence: () => ports.phases(f.row())!.find(({ id }) => id === "1")!.tasks.map((each) => each.evidence),
    async carry() {
      const [carried] = await carryAll(ports, { store: crews.store, run, by });
      return carried && "reason" in carried.ran ? carried.ran.reason : "";
    },
    heard: () => valueOf(unsaidIn(crews.hub, run)).join("\n"),
  };
}

test("each task gets what was seen, on one line with the day and the commit, and the phase ends", async () => {
  const it = await checking();
  it.commits.push(MARCH, says("a222222", "The import ran.", "Spec-Evidence: 1.2", ...DONE));
  await it.carry();
  expect(it.evidence()).toEqual([expect.stringMatching(/^The page shows March\. · cloud worker, \d{4}-\d\d-\d\d, commit a111111$/), expect.stringMatching(/^The import ran\. .*commit a222222$/)]);
  expect(it.events).toEqual(["land a222222", "deliver a222222"]);
  expect(it.f.row().state).toBe("ended");
});

test("what is said after the tick only reaches the overseer, once, also when a process died before the row was saved", async () => {
  const it = await checking();
  it.commits.push(MARCH);
  await it.carry();
  const kept = it.evidence();
  it.row({ cloud: { ...it.f.row().cloud!, carried: undefined } });
  await it.carry();
  expect(it.heard()).toBe("");
  it.commits.push(says("a333333", "Now it shows April.", "Spec-Evidence: 1.1"));
  await it.carry();
  expect(it.evidence()).toEqual(kept);
  expect(it.heard()).toContain("Now it shows April.");
  const told = it.heard();
  it.commits.push(says("a444444", "Going on."));
  await it.carry();
  expect(it.heard()).toBe(told);
});

test.each(["code", "setup"] as const)("a phase that is %s by now takes nothing of a check, and the overseer hears why until the worker leaves", async (work) => {
  const it = await checking();
  it.commits.push(MARCH, says("a222222", "The import ran.", "Spec-Evidence: 1.2"));
  it.board(work, "1.1", "1.2");
  for (const _ of ["first", "again"]) expect(await it.carry()).toContain("crew launch execute alpha 1");
  expect([it.evidence(), it.events]).toEqual([[undefined, undefined], []]);
  it.row({ cloud: { ...it.f.row().cloud!, leaves: { by: 0, why: "back" } } });
  await it.carry();
  expect(it.f.row().state).toBe("ended");
  const note = it.ports.noteNow(it.f.row()).text;
  for (const words of ["shows\nMarch", "The import ran."]) expect(note).toContain(words);
});

test("a change that was noted reaches whoever goes on, whatever the worker said after it", async () => {
  const it = await checking();
  it.board("setup", "1.1", "1.2");
  it.row({ launch: { work: "setup" }, cloud: { ...it.f.row().cloud!, leaves: { by: 0, why: "silent" } } });
  it.commits.push(MARCH, says("a222222", "Creating the account a@example.com. Check: the list of accounts."), says("a333333", "Still here."));
  await it.carry();
  expect(it.f.row().state).toBe("ended");
  const note = it.ports.noteNow(it.f.row()).text;
  for (const words of ["Creating the account a@example.com", "Still here."]) expect(note).toContain(words);
  expect(note, "it stands at its task").not.toContain("March");
});

test("the kind is asked again between landing and the tick, and before the delivery", async () => {
  const it = await checking(), { land } = it.ports;
  it.commits.push(MARCH);
  it.ports.land = async (...args) => { it.board("setup", "1.1", "1.2"); return land(...args); };
  expect(await it.carry()).toContain("setup");
  expect(it.evidence()).toEqual([undefined, undefined]);

  it.ports.land = land;
  it.board("check", "1.1");
  await it.carry();
  it.commits.push(says("a555555", "All seen.", ...DONE));
  it.row({ cloud: { ...it.f.row().cloud!, carried: "a555555" } });
  it.ports.phases = () => [{ id: "1", work: "design", code: false, tasks: [task({ done: true })] }];
  expect(await it.carry()).toContain("design");
  expect(it.events.filter((event) => event.startsWith("deliver"))).toEqual([]);
});

test("evidence never reads as the commit that closed code", () => {
  for (const saw of ["1240000 rows imported", `${"d".repeat(40)} on origin/main is deployed`]) {
    const evidence = evidenceLine({ saw, sha: "a".repeat(40) }, "2026-12-30");
    expect([taskCommit({ evidence }), pushedCommit(evidence)]).toEqual([undefined, undefined]);
    expect(evidence).toContain(saw);
  }
});
