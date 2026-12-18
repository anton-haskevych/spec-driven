import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { startIndependent } from "../crew/independent";
import { readReservations } from "../crew/machine-participants";
import { reservationOf } from "../crew/reservations-document";
import type { WorkerHandle } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../runtime/sessions";
import { readyRow } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, tickPorts } from "./crew-tick-fast";
import { enrolled } from "./machine-fixture";

function native(repository: string, spec: string, id: string, slot: number): WorkerHandle {
  const thread = spec + "-" + id;
  return { session: { source: LOCAL_CODEX, id: thread }, turn: "turn-" + id,
    reservation: { repository, source: LOCAL_CODEX, run: "run-" + spec + ".md", generation: "original", slot,
      launchKey: crypto.randomUUID(), revision: "sha256:" + "a".repeat(64), machine: "mac", user: "anton",
      target: { kind: "execute", spec, id }, cwd: "/trees/" + thread,
      checkout: { branch: "feat/" + spec, head: "a".repeat(40), hold: true } } };
}

test("one ordinary tick after restart fills the crew and leaves all six old assignments intact", async () => {
  const tree = crewTree();
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    const other = join(root, "other/.git");
    const directory = join(root, "machine");
    tree.run({ workers: 3 });
    mkdirSync(other, { recursive: true });
    mkdirSync(directory);
    enrolled(directory, [common, other]);
    const handles = [native(other, "overseer-delivery", "2", 1), native(other, "overseer-delivery", "4b", 2),
      native(other, "competition-directory-enrichment", "1a", 1), native(other, "competition-directory-enrichment", "8b", 2)];
    const workers = handles.map(handle => ({ state: "owned", handle }));
    const path = tree.write("other/.git/spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers }));
    const before = readFileSync(path, "utf8");
    const failed = agent("failed", "failed", "no-empty-value-gets-past execute 5");
    const parked = agent("parked", "stopped", "migration-reconciliation-rules execute 10c");
    const jobs = [failed, parked];
    const ready = ["first", "second", "third"].map(spec => readyRow({ spec, phase: "1" }));
    const stale = [agent("failed", "unknown", failed.name), agent("parked", "blocked", parked.name),
      ...handles.map(h => agent(h.session.id, "blocked", h.reservation.target.spec + " execute " + h.reservation.target.id))];
    const { fake } = tickPorts({ ready }, stale);
    const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: jobs }),
      machine: { host: "mac", automatic: true, directory: () => directory,
        stopped: async seen => seen.filter(h => handles.some(original => original.turn === h.turn)) },
      claude: ready.map(({ spec }, i) => [["claude", "--bg", "-n", spec + " execute 1"],
        { stdout: "backgrounded · a1" + i + " · " + spec + " execute 1" }]),
      place: async spec => ({ ok: true, value: { kind: "found", path: "/trees/" + spec, branch: "feat/" + spec } }),
    });
    const report = await crewTick(root, [], deps, { world: fake.world, agents: fake.agents });
    expect(readReservations(common)?.map(w => reservationOf(w).target.spec), report).toEqual(["first", "second", "third"]);
    expect(report).toContain("3 launched");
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
    save(handle);
    const replacement = native(other, "old", "1", 1);
    const jobs = Array.from({ length: 5 }, (_, i) => agent("j" + i, "working", "outside execute " + (i + 1)));
    const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: jobs }),
      machine: { automatic: true, host: "mac", directory: () => directory,
        stopped: async () => { save(replacement); return [handle]; } } });
    const take = () => startIndependent(root, deps, "different", "1", true);
    expect((await take()).ok).toBeFalse();
    expect(readReservations(common)).toEqual([]);
    expect(readReservations(other)).toEqual([{ state: "owned", handle: replacement }]);
    deps.machine!.stopped = async () => [replacement];
    expect((await take()).ok).toBeTrue();
  } finally { tree.cleanup(); }
});
