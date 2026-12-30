import { afterEach, expect, test } from "bun:test";
import { claimsOf } from "../claims/claim-store";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { valueOf } from "./hub-fixture";
import { crewWorkers } from "../commands/crew/crew-workers";
import { prCommand } from "../commands/pr";
import { run } from "../dispatch";
import { lookAfterAll } from "../crew/actions/tick";
import type { StartLookup, WorkerHost } from "../runtime/worker-host";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { ghPrViewJson } from "./pr-factories";
import { routeGh, sequencedRunner } from "./stub-runner";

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
  expect(await f.session("stranger").run(FIRST[0]!, async ({ assignment }) => String(assignment))).toBe("undefined");
  expect(f.workers()).toMatchObject([{ state: "uncertain" }]);
  const worker = f.session(FULL, f.lane, TITLE);
  for (const first of FIRST) await worker.run(first, async ({ assignment }) => {
    expect(f.workers()).toMatchObject([{ state: "started", session: FULL, slot: 1 }]);
    expect(assignment).toMatchObject({ spec: "alpha", phase: "1", cwd: f.lane, person: f.runs()[0]!.runner, ofSpecCrew: true, branch: "feat/alpha-pr-a", head: "a".repeat(40), hasClaimed: false });
    return "";
  });
  expect(await worker.run("claim take alpha 2", async ({ assignment }) => String(assignment))).toBe("undefined");
});

test("personal claim choices never enter an arriving worker or change the competing claim", async () => {
  const f = await newCrew();
  f.state.lost = true;
  await f.tick();
  const worker = f.session(FULL, f.lane, TITLE);
  const { hub, project } = f.crews;
  putClaim(hub, project, claim(), { host: "other", user: "Taras" });
  const snapshot = () => ({ claims: valueOf(claimsOf(hub, project)), workers: f.workers(), queue: f.crews.store.read().queue });
  const held = snapshot();
  for (const word of ["--continue", "--take-over"]) {
    for (const command of [`claim take alpha 1 ${word}`, `claim take ${word} alpha 1`, `claim ${word} take alpha 1`, `claim take alpha ${word} 1`]) {
      expect(await worker.run(command), command).toContain("only a person");
      expect(snapshot()).toEqual(held);
    }
  }
  expect(await worker.run("context execute alpha 1", async ({ assignment }) => assignment?.phase ?? "")).toBe("1");
  expect(f.workers()).toMatchObject([{ state: "started", session: FULL, slot: 1 }]);
  expect(await worker.run("claim take --continue alpha 1")).toContain("only a person");
  expect(await f.session("person", f.root).run("claim take --take-over alpha 1")).toBe("ran");
});

test("a session its crew sent never counts as a direct owner, whatever it asks for and after its launch was closed", async () => {
  const f = await newCrew();
  await f.tick();
  f.tree.spec("alpha", { "CLAUDE.md": "# Alpha", "design.md": "# Design", "technical.md": "# Technical", "ledger/INDEX.md": "# Ledger",
    "progress.md": "- [ ] Phase 1 — Cart → `phases/phase-1.md`\n", "phases/phase-1.md": "- [ ] total\n" });
  const worker = f.session(FULL, f.lane, TITLE), stranger = f.session("stranger", f.root);
  const ask = async (request: string, session = worker, expected = false) => {
    let offered = false;
    const args = ["context", ...request.split(" ")];
    const said = await session.run(args.join(" "), (given) => run(args, f.root, { ...given, crews: f.crews, deps: session.deps, onWorkflow: () => { offered = true; } }));
    expect(offered, request).toBe(expected);
    return said;
  };
  expect(await ask("execute alpha 1", stranger, true)).toContain("Picked: Phase 1");
  for (const request of ["execute alpha", "execute alpha 2", "execute alpha next", "execute other 1"]) expect(await ask(request)).toStartWith("Stop: a crew sent this session for alpha 1.");
  f.close(FULL);
  expect(await f.session("next").enter("1")).toBe("in");
  for (const request of ["execute alpha 1", "execute alpha"]) expect(await ask(request)).toStartWith("Stop: this session worked for a crew on alpha 1");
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

const THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824", ME = "codex-" + THREAD;

// A Codex worker whose start was sent, and nobody heard what came of it.
async function lostCodexStart(host: Partial<WorkerHost>) {
  const f = await newCrew();
  Object.assign(f.deps.hosts.codex, host);
  f.add({ workers: [{ id: "w1", project: f.crews.project, run: f.runs()[0]!.id, host: "codex", kind: "execute", spec: "alpha", target: "1", title: TITLE, madeAt: f.now(), state: "uncertain",
    slot: 1, cwd: f.lane, branch: "feat/alpha-pr-a", launch: { revision: "r" }, sentAt: f.now(), thread: THREAD, digest: "d" }] });
  return f;
}

test("a Codex worker whose start was lost enters only with its first turn, and its end leaves a proof", async () => {
  let found: StartLookup = { kind: "unknown", reason: "Codex doesn't answer" };
  const f = await lostCodexStart({ find: async () => found, endProof: async ({ assignment }) => "proof of " + assignment?.firstTurn });
  const worker = f.session(ME);
  const before = f.workers();
  await expect(worker.run("claim take alpha 1", async () => { throw Error("dispatched"); })).rejects.toThrow("Codex doesn't answer");
  expect(f.workers()).toEqual(before);

  found = { kind: "found", worker: { id: ME, sessionId: ME, firstTurn: "turn-1" } };
  expect(await worker.run("claim take alpha 1", async ({ assignment }) => String(assignment?.phase))).toBe("1");
  expect(f.workers()).toMatchObject([{ state: "started", session: ME, turn: "turn-1" }]);
  await worker.run("push");
  expect(f.workers()[0]).not.toHaveProperty("shutdown");
  await worker.run("session end", async ({ ended }) => { await ended?.(); return "ended"; });
  expect(f.workers()).toMatchObject([{ state: "started", shutdown: "proof of turn-1" }]);
});

test("whoever works for a crew takes no other phase, and an overseer takes none", async () => {
  const f = await newCrew({ spec: undefined });
  await f.tick();
  const worker = f.session(FULL, f.lane, TITLE);
  await worker.run("claim take alpha 1");
  expect(await worker.enter("3")).toContain("not what it was sent for");
  expect(await f.session(OWN, f.root).enter("3")).toContain("not what it was sent for");
  expect(await f.session("somebody", "/elsewhere").enter("3")).toBe("in");
});

test("a babysitter that was sent to hold a PR can't merge it, and GitHub is asked for nothing but the PR", async () => {
  const f = await newCrew();
  f.add({ workers: [{ id: "w1", project: f.crews.project, run: f.runs()[0]!.id, host: "claude", kind: "babysit", spec: "alpha", target: "A", title: "alpha babysit A", madeAt: f.now(), state: "started",
    cwd: f.lane, branch: "feat/alpha-pr-a", launch: { hold: true }, session: FULL }] });
  const gh = sequencedRunner([[["gh", "pr", "view"], [{ stdout: ghPrViewJson({ number: 7, headRefName: "feat/alpha-pr-a" }) }]]]);
  const as = (session: string) => ({ crews: f.crews, deps: { ...f.deps, env: { CLAUDE_CODE_SESSION_ID: session }, runner: routeGh(gh, f.deps.runner) } });
  for (const how of [[], ["--now"]]) expect(await prCommand(f.lane, ["merge", "7", ...how], as(FULL))).toContain("started with hold");
  expect(await prCommand(f.lane, ["merge", "7"], { ...as("somebody"), hold: true })).toContain("started with hold");
  expect(gh.calls.every((call) => call[1] === "pr" && call[2] === "view")).toBeTrue();
});
