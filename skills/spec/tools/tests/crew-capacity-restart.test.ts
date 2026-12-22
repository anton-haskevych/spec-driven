import { phaseState } from "./factories";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync, readFileSync, realpathSync, unlinkSync } from "node:fs";
import { attemptFile } from "../crew/pickup-evidence";
import { dirname, join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { jobInventory } from "../runtime/claude/job-inventory";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { readReservations } from "../crew/machine-participants";
import { reservationOf } from "../crew/reservations-document";
import type { WorkerHandle } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../runtime/sessions";
import { boardInputs, readyRow, specFixture } from "./board-factories";
import type { CrewDeps } from "../crew/deps";
import { claudeWorkersIn, fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, OWN, tickPorts } from "./crew-tick-fast";
import { readClaudeWorkers } from "../runtime/claude/workers";
import type { CodexFacts } from "../runtime/liveness";
import type { WorkerReaders } from "../runtime/worker-readings";
import { stubRunner } from "./stub-runner";
import { enrolled } from "./machine-fixture";

function native(repository: string, spec: string, id: string, slot: number): WorkerHandle {
  const thread = spec + "-" + id;
  return { session: { source: LOCAL_CODEX, id: thread }, turn: "turn-" + id,
    reservation: { repository, source: LOCAL_CODEX, run: "run-" + spec + ".md", generation: "original", slot,
      launchKey: crypto.randomUUID(), revision: "sha256:" + "a".repeat(64), machine: "mac", user: "anton",
      target: { kind: "execute", spec, id }, cwd: "/trees/" + thread,
      checkout: { branch: "feat/" + spec, head: "a".repeat(40), hold: true } } };
}

const allStopped: WorkerReaders["codex"] = async refs => refs.map((): CodexFacts => ({ runtime: "codex", turn: "finished", shutdown: "verified" }));

const STARTED = "Thu Oct  1 22:53:33 2026";
const processFile = (pid: number, sessionId: string) =>
  JSON.stringify({ pid, sessionId, cwd: "/missing", procStart: STARTED, updatedAt: "2026-11-17T06:22:00-08:00", status: "busy" });

function passiveJobs(tree: ReturnType<typeof crewTree>) {
  const parked = { id: "a1234567", sessionId: "a1234567-1234-4567-8912-123456789abc", name: "migration-reconciliation-rules execute 10c",
    kind: "background", state: "blocked" as const, cwd: "/missing", updatedAt: "2026-11-17T06:22:00-08:00",
    inFlight: { tasks: 0, queued: 0, drainableMonitors: 0, kinds: [] } };
  const failed = { id: "b1234567", sessionId: "b1234567-1234-4567-8912-123456789abc", name: "no-empty-value-gets-past execute 5",
    kind: "background", state: "failed", cwd: "/removed" };
  for (const job of [parked, failed]) tree.write("passive/jobs/" + job.id + "/state.json", JSON.stringify(job));
  return parked;
}

test("after restart a blocked job costs a slot only while its process lives", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    const other = join(root, "other/.git");
    const directory = join(root, "machine");
    tree.run({ workers: 6 });
    mkdirSync(other, { recursive: true });
    mkdirSync(directory);
    enrolled(directory, [common, other]);
    const handles = [native(other, "overseer-delivery", "2", 1), native(other, "overseer-delivery", "4b", 2),
      native(other, "competition-directory-enrichment", "1a", 1), native(other, "competition-directory-enrichment", "8b", 2)];
    const workers = handles.map(handle => ({ state: "owned", handle }));
    const path = tree.write("other/.git/spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers }));
    const before = readFileSync(path, "utf8");
    const home = join(root, "passive");
    const parked = passiveJobs(tree);
    tree.write("passive/sessions/1001.json", processFile(1001, OWN));
    const running = tree.write("passive/sessions/1002.json", processFile(1002, parked.sessionId));
    const runner = stubRunner([[["ps"], { stdout: `1001 ${STARTED}\n1002 ${STARTED}\n` }]]);
    const passed = stubRunner([[["ps"], { stdout: `1001 ${STARTED}\n` }]]);
    const ps = () => existsSync(running) ? runner : passed;
    const inventory = () => jobInventory(home, home, ps());
    const ready = ["first", "second", "third", "fourth", "fifth", "sixth"].map(spec => readyRow({ spec, phase: "1" }));
    const stale = [agent("failed", "unknown", "no-empty-value-gets-past execute 5"), parked,
      ...handles.map(h => agent(h.session.id, "blocked", h.reservation.target.spec + " execute " + h.reservation.target.id))];
    const inputs = boardInputs(ready.map(r => specFixture(r.spec, { phases: [phaseState()] })),
      { sessions: { ok: true, value: [] } });
    const { fake } = tickPorts({ ready, states: inputs.states }, stale);
    const deps = fastCrewDeps(root, { env, agents: inventory, observeBoard: async () => ({ ok: true, value: inputs }),
      now: () => new Date("2026-11-18T06:22:00-08:00"), claudeHome: home,
      workers: { claude: () => readClaudeWorkers(home, ps()), codex: allStopped },
      machine: { host: "mac", automatic: true, directory: () => directory },
      claude: ready.map(({ spec }, i) => [["claude", "--bg", "-n", spec + " execute 1"],
        { stdout: "backgrounded · a1" + i + " · " + spec + " execute 1" }]),
      place: async spec => ({ ok: true, value: { kind: "found", path: "/trees/" + spec, branch: "feat/" + spec } }),
    });
    const report = await crewTick(root, [], deps, { world: fake.world, agents: fake.agents });
    expect(readReservations(common)?.map(w => reservationOf(w).target.spec), report).toEqual(ready.slice(0, 5).map(r => r.spec));
    expect(report).toContain("5 launched");
    expect(report).toContain(parked.name);
    expect(report).toContain("first execute 1");
    expect(report).toContain("starting");
    expect(report).toContain("2026-11-17");
    expect(report).not.toContain("no-empty-value-gets-past");
    expect(report).not.toContain("competition-directory-enrichment");
    unlinkSync(running);
    const resumed = await crewTick(root, [], deps, { world: fake.world, agents: fake.agents });
    expect(resumed).toContain("1 launched");
    expect(readReservations(common)?.map(w => reservationOf(w).target.spec)).toEqual(ready.map(r => r.spec));
    expect(readFileSync(path, "utf8")).toBe(before);
  } finally { tree.cleanup(); }
});

test("late shutdown evidence cannot discount a replacement when an independent worker asks for the last slot", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    const other = join(root, "old/.git");
    const directory = join(root, "machine");
    for (const dir of [common, other, directory]) mkdirSync(dir, { recursive: true });
    enrolled(directory, [common, other]);
    const handle = native(other, "old", "1", 1);
    const save = (h: WorkerHandle) => tree.write("old/.git/spec-board/crew/reservations.json",
      JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle: h }] }));
    tree.write("old/.git/spec-board/crew/reservations.json", JSON.stringify({
      schemaVersion: 1, workers: [{ state: "starting", reservation: handle.reservation }],
    }));
    const replacement = native(other, "old", "1", 1);
    const jobs = Array.from({ length: 4 }, (_, i) => agent("j" + i, "working", "outside execute " + (i + 1)));
    let placed = false;
    const deps: CrewDeps = fastCrewDeps(root, { env, agents() {
      if (!placed) {
        save(handle);
        placed = true;
      }
      return { ok: true, value: jobs };
    }, machine: { automatic: true, host: "mac", directory: () => directory,
 },
      workers: { claude: () => claudeWorkersIn(deps), codex: async refs => { save(replacement); return allStopped(refs); } } });
    const take = () => startIndependent(root, deps, "different", "1", true);
    expect((await take()).ok).toBeTrue();
    expect(readReservations(other)).toEqual([{ state: "owned", handle }]);
    expect(await releaseIndependent(root, deps, "different", ["1"])).toBeTrue();
    jobs.push(agent("fifth", "working", "outside execute 5"));
    expect((await take()).ok).toBeFalse();
    expect(readReservations(common)).toEqual([]);
    expect(readReservations(other)).toEqual([{ state: "owned", handle: replacement }]);
    const evidence = () => attemptFile(replacement.reservation) + ".message";
    deps.workers.codex = async refs => {
      mkdirSync(dirname(evidence()), { recursive: true });
      writeFileSync(evidence(), "pending");
      return allStopped(refs);
    };
    expect((await take()).ok).toBeFalse();
    expect(readFileSync(evidence(), "utf8")).toBe("pending");
    writeFileSync(evidence(), "observed " + "a".repeat(64));
    deps.workers.codex = async refs => {
      writeFileSync(evidence(), "observed " + "b".repeat(64));
      return allStopped(refs);
    };
    expect((await take()).ok).toBeFalse();
    expect(readReservations(common)).toEqual([]);
    deps.workers.codex = allStopped;
    expect((await take()).ok).toBeTrue();
  } finally { tree.cleanup(); }
});
