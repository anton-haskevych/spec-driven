import { afterEach, expect, test } from "bun:test";
import { withWorkspaceLease } from "../workspaces/coordination";
import { betweenWrites } from "../workspaces/admission";
import { crewWorkers } from "../commands/crew/crew-workers";
import { lookAfterAll } from "../crew/actions/tick";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";

// The commands of a session whose crew is in the hub, from its first one on.

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
const newCrew = async (options?: Parameters<typeof crewInHub>[0]) => crew = await crewInHub(options);
const FULL = "dead0001-1234-4567-8912-123456789abc", TITLE = "alpha execute 1";
const FIRST = ["context execute alpha 1", "trees place alpha 1", "join alpha", "claim take alpha 1"];
const lookAfter = (f: CrewInHub) => lookAfterAll({ store: f.crews.store, by: OWN, workers: crewWorkers(f.crews, f.root, f.deps) });

test("a worker whose start was never confirmed enters with its first command", async () => {
  const f = await newCrew();
  f.state.lost = true;
  await f.tick();
  expect(f.workers()).toMatchObject([{ state: "uncertain" }]);
  expect(f.workers()[0]).not.toHaveProperty("session");
  expect(await f.session("stranger").run(FIRST[0]!, async (assignment) => String(assignment))).toBe("undefined");
  expect(f.workers()).toMatchObject([{ state: "uncertain" }]);
  const worker = f.session(FULL, f.lane, TITLE);
  for (const first of FIRST) await worker.run(first, async (assignment) => {
    expect(f.workers()).toMatchObject([{ state: "started", session: FULL, slot: 1 }]);
    expect(assignment).toMatchObject({ spec: "alpha", phase: "1", cwd: f.lane, person: f.runs()[0]!.runner, ofSpecCrew: true, branch: "feat/alpha-pr-a", head: "a".repeat(40), hasClaimed: false });
    return "";
  });
  expect(await worker.run("claim take alpha 2", async (assignment) => String(assignment))).toBe("undefined");
});

test("a worker that is closed while it waits for the lock does not enter", async () => {
  const f = await newCrew();
  await f.tick();
  const worker = f.session(FULL, f.lane, TITLE);
  let entering: Promise<string> | undefined;
  await withWorkspaceLease(f.root, f.deps.runner, async () => {
    entering = worker.run(FIRST[0]!);
    entering.catch(() => {});
    await Bun.sleep(20);
    f.close(FULL);
    return { ok: true, value: true };
  });
  await expect(entering).rejects.toThrow("gave this work to somebody else");
});

const WRITES = ["claim take alpha 1", "claim take alpha 1 --take-over", "push", "merge-back alpha --push"];

test("a worker that was given up can't write for its phase once somebody else has it", async () => {
  const f = await newCrew();
  await f.tick();
  f.close(FULL);
  const next = f.session("next");
  expect(await next.enter("1")).toBe("in");
  const worker = f.session(FULL, f.lane, TITLE);
  for (const write of WRITES) await expect(worker.run(write, async () => { throw Error("dispatched"); })).rejects.toThrow("launch on alpha execute 1 was closed");
  for (const other of ["claim release alpha 1", "session end", "claim take alpha 3"]) expect(await worker.run(other)).toBe("ran");
  expect(await next.run("push")).toBe("ran");
  expect(f.workers()).toMatchObject([{ state: "ended", astray: true }, { session: "next", state: "started" }]);
});

test.each(["push", "claim take alpha 1"])("a worker somebody resumed by hand has its place back before it writes: %s", async (write) => {
  const f = await newCrew();
  await f.tick();
  f.close(FULL);
  expect(f.workers()).toMatchObject([{ state: "ended" }]);
  // Long after any tick would have noticed.
  f.later(24 * 60);
  expect(await f.session(FULL, f.lane, TITLE).run(write)).toBe("ran");
  expect(f.workers()).toMatchObject([{ state: "started", slot: 1 }]);
});

test("a start that was given up and arrives after all gets its place back", async () => {
  const f = await newCrew();
  f.state.lost = true;
  await f.tick();
  // The process that sent it is gone.
  f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => ({ ...worker, sender: "gone" })) } }));
  f.later();
  await lookAfter(f);
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
  const worker = f.session(FULL, f.lane, TITLE);
  f.jobs.set("dead0001", { sessionId: FULL, settled: false, updatedAt: new Date(f.now()).toISOString(), createdAt: new Date(f.now()).toISOString(), name: TITLE, cwd: f.lane });
  expect(await worker.run(FIRST[0]!)).toBe("ran");
  expect(f.workers()).toMatchObject([{ state: "started" }]);
});

test("a write that waited while its worker was given up is refused when it goes on", async () => {
  const f = await newCrew();
  await f.tick();
  const worker = f.session(FULL, f.lane, TITLE);
  const written: string[] = [];
  await expect(worker.run("merge-back alpha", async () => {
    await betweenWrites(async () => f.close(FULL));
    written.push("merged");
    return "ran";
  })).rejects.toThrow("was closed");
  expect(written).toEqual([]);
});
