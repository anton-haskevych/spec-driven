import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { claimsOf, storeReleased, storeTaken } from "../../claims/claim-store";
import { bookkeeping } from "../../hub/change";
import { eventsAfter, newestEvent } from "../../hub/events";
import type { Hub } from "../../hub/open";
import { storedTip } from "../../record/confirmed";
import { storeWrite } from "../../record/confirm-write";
import { beginRound, storeRound } from "../../sync/round";
import { fakeOrigin, type FakeOrigin } from "../fake-origin";
import { hubFolder, valueOf } from "../hub-fixture";
import { holdsInEveryOrder, LONG_SEARCH_MS } from "./random-orders";

// Two machines, each with a hub, and two clones on the first. Anything can happen between reading the remote and storing
// it, and a command can lose its reply or sleep before it tells its hub.
const LEASE = 45_000;
const PEOPLE = ["anton", "taras"] as const;
const PHASES = ["1", "2"] as const;

type Clone = ReturnType<FakeOrigin["clone"]>;
interface Machine {
  hub: Hub;
  clones: Clone[];
  asleep: (() => void)[];
  tips: string[];
  // Claims whose own command told this hub, by commit, and it was saved.
  told: { taken: Set<string>; freed: Set<string> };
}

const clone = fc.constantFrom(0, 1, 2);
const phase = fc.constantFrom(...PHASES);
const step = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("round" as const), clone, sleeps: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("write" as const), clone, tells: fc.constantFrom("now", "later", "never") }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("take" as const), clone, phase, tells: fc.constantFrom("now", "later", "never") }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("free" as const), clone, phase, tells: fc.constantFrom("now", "later", "never") }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("wake" as const), clone, which: fc.nat(5) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("time" as const), clone, ms: fc.constantFrom(1_000, LEASE + 1) }) },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

// Every run is a project of its own in the same two files, because opening a file takes longer than a run.
function world(hubs: readonly [Hub, Hub], project: string) {
  const origin = fakeOrigin();
  origin.write("anton", "start", { "specs/tags/spec.json": "0" });
  const machine = (hub: Hub, clones: number): Machine => ({ hub, clones: Array.from({ length: clones }, origin.clone), asleep: [], tips: [], told: { taken: new Set(), freed: new Set() } });
  const machines = [machine(hubs[0], 2), machine(hubs[1], 1)];
  let now = 1;
  let holder = 0;

  const place = (index: number) => (index < 2 ? { of: machines[0]!, clone: machines[0]!.clones[index]!, person: PEOPLE[0] } : { of: machines[1]!, clone: machines[1]!.clones[0]!, person: PEOPLE[1] });
  const tell = (of: Machine, when: string, told: () => void) => {
    if (when === "now") told();
    if (when === "later") of.asleep.push(told);
  };
  // Whoever tells the hub late is only believed when nobody said anything about that phase since. A machine can't know which
  // of two claims is the newer one, so the next round decides.
  const wasSilent = ({ hub }: Machine, phase: string, since: number) => !valueOf(eventsAfter(hub, { hub: hub.id, seq: since })).events
    .some((event) => event.project === project && event.phase === phase && (event.kind === "claim-taken" || event.kind === "claim-released"));
  const round = ({ of, clone }: ReturnType<typeof place>, sleeps: boolean) => {
    const lease = valueOf(bookkeeping.takeLease(of.hub, project, `holder-${++holder}`, now, LEASE));
    if (!lease) return;
    const begun = valueOf(beginRound(of.hub, project, lease, now));
    const state = valueOf(clone.state(begun.known));
    const store = () => {
      const before = snapshot(of.hub, project);
      const owner = of.hub.db.query<{ epoch: number }, [string]>("SELECT epoch FROM leases WHERE name = ?").get(project)?.epoch;
      storeRound(of.hub, begun, state, clone.history);
      if (owner !== lease.epoch) expect(snapshot(of.hub, project)).toEqual(before);
      valueOf(bookkeeping.giveBackLease(of.hub, lease));
    };
    sleeps ? of.asleep.push(store) : store();
  };

  function run(step: Step) {
    const at = place(step.clone);
    const { of, clone, person } = at;
    now += 10;
    if (step.kind === "time") now += step.ms;
    if (step.kind === "round") round(at, step.sleeps);
    if (step.kind === "wake") of.asleep.splice(step.which % Math.max(1, of.asleep.length), 1)[0]?.();
    if (step.kind === "write") {
      const began = now;
      const tip = origin.write(person, `change ${now}`, { "specs/tags/spec.json": String(now) });
      clone.knows(tip);
      tell(of, step.tells, () => storeWrite(of.hub, project, clone.history, tip, began));
    }
    if (step.kind === "take") {
      const since = valueOf(newestEvent(of.hub));
      const claim = origin.take(person, "tags", step.phase);
      if (claim) tell(of, step.tells, () => {
        const isNews = wasSilent(of, step.phase, since);
        storeTaken(of.hub, project, claim, since, true);
        if (isNews && origin.claims.get(`tags#${step.phase}`) === claim) of.told.taken.add(claim.sha);
      });
    }
    if (step.kind === "free" && origin.claims.get(`tags#${step.phase}`)?.holder.user === person) {
      const since = valueOf(newestEvent(of.hub));
      const { claim, holder } = origin.claims.get(`tags#${step.phase}`)!;
      const sha = origin.free("tags", step.phase)!;
      tell(of, step.tells, () => {
        const isNews = wasSilent(of, step.phase, since);
        storeReleased(of.hub, { project, spec: "tags", phase: step.phase, session: claim.sessionId, person: holder.user, machine: holder.host, cwd: claim.workspace, takenAt: claim.claimedAt, sha }, since);
        if (isNews) of.told.freed.add(sha);
      });
    }
  }

  function check() {
    const log = origin.log().map(({ id }) => id);
    for (const of of machines) {
      // A round that read the remote earlier can't undo what a command here said since.
      const known = valueOf(claimsOf(of.hub, project)).flatMap(({ sha }) => sha ?? []);
      expect([...origin.claims.values()].filter(({ sha }) => of.told.taken.has(sha) && !known.includes(sha))).toEqual([]);
      expect(known.filter((sha) => of.told.freed.has(sha))).toEqual([]);
      const tip = valueOf(storedTip(of.hub, project));
      if (tip === undefined) continue;
      of.tips.push(tip);
      expect(log.indexOf(tip)).toBeGreaterThanOrEqual(log.indexOf(of.tips.at(-2) ?? tip));
    }
  }

  // Everybody wakes up, then one quiet round each.
  function settle() {
    for (const of of machines) for (const wake of of.asleep.splice(0)) wake();
    now += LEASE + 1;
    for (const index of [0, 2]) round(place(index), false);
    const claims = [...origin.claims.values()].map(({ claim, holder, sha }) => [claim.phase, holder.user, sha]).sort();
    for (const { hub } of machines) {
      expect(valueOf(storedTip(hub, project))).toBe(origin.tip());
      expect(hub.db.query("SELECT body FROM documents WHERE project = ?").all(project)).toEqual([{ body: origin.log().at(-1)!.files.get("specs/tags/spec.json") }]);
      expect(valueOf(claimsOf(hub, project)).map(({ phase, person, sha }) => [phase, person, sha]).sort()).toEqual(claims);
      const told = valueOf(eventsAfter(hub, { hub: hub.id, seq: 0 })).events.filter((event) => event.project === project && event.kind === "board-changed").map(({ text, person }) => `${person} ${text}`);
      const all = origin.log().map(({ person, subject }) => `${person} ${subject.replace("record: ", "")}`);
      // Everything since this hub first read the board, once and in order.
      expect(told).toEqual(all.slice(all.length - told.length));
      expect(new Set(told).size).toBe(told.length);
    }
  }
  return { run, check, settle };
}

const snapshot = (hub: Hub, project: string) => [
  "SELECT record_tip, record_at, claims_at FROM synced WHERE project = ?", "SELECT path, body FROM documents WHERE project = ?",
  "SELECT spec, phase, remote_sha FROM claims WHERE project = ?", "SELECT max(seq) AS seq FROM events WHERE project = ?",
].map((query) => hub.db.query(query).all(project));

test("two machines and two clones agree with the remote after any order of rounds, commands, sleep and lost replies", async () => {
  using first = hubFolder();
  using second = hubFolder();
  const hubs = [first.open(), second.open()] as const;
  let run = 0;
  await holdsInEveryOrder(fc.array(step, { minLength: 5, maxLength: 25 }), (steps) => {
    const all = world(hubs, `project-${++run}`);
    for (const each of steps) {
      all.run(each);
      all.check();
    }
    all.settle();
  }, 150);
}, LONG_SEARCH_MS);
