import { setSystemTime } from "bun:test";
import { claimsOf } from "../../claims/claim-store";
import { newestEvent } from "../../hub/events";
import { read, type Hub } from "../../hub/open";
import { confirmedIn } from "../../record/confirmed";
import { isSomethingLeft } from "../../record/sending-turn";
import { unsentIn, type SavedChange } from "../../record/unsent";
import { legacyClaudeRef } from "../../sessions/own";
import { valueOf } from "../hub-fixture";
import { personsComputer, type PersonsComputer } from "./persons-computer";
import { processes, type Process } from "./processes";
import { sharedOrigin, type Phase } from "./shared-origin";
import { keyOf, toldAboutClaims } from "./told-about-claims";

export const SESSIONS = [{ id: "a", on: 0 }, { id: "b", on: 0 }, { id: "c", on: 1 }] as const;
export type Session = (typeof SESSIONS)[number];
export type What = { task: string; branch: string } | "adds a task";

export interface Saved extends Phase { session: string; by: PersonsComputer; marker: string; what: { task: string; commit: string } | { text: string } }

// Two people at work on the same two specs, with one origin between their computers. What they save, take and give back goes
// through the real code, one process at a time.
export function twoPeople(hubs: readonly [Hub, Hub], folder: string, project: string) {
  let now = Date.parse("2026-12-23T10:00:00Z");
  const pass = (ms: number) => { setSystemTime(new Date(now += ms)); };
  pass(0);
  const jobs = processes(), due = new Map<string, number>();
  async function wait(self: Process, ms: number) {
    const until = now + ms;
    due.set(self.id, until);
    await self.outside("waits");
    if (now < until) pass(until - now);
  }

  const origin = sharedOrigin(() => now), saved: Saved[] = [], wrong: string[] = [];
  const around = { origin, jobs, project, folder, wait, now: () => now };
  const computers = [personsComputer(around, "anton", hubs[0], ["a", "b"]), personsComputer(around, "taras", hubs[1], ["c"])] as const;
  const hereOf = ({ hub }: PersonsComputer) => valueOf(read(hub, (db) => ({ confirmed: confirmedIn(db, project), unsent: unsentIn(db, project), isLeft: isSomethingLeft(db, project, now) })));
  const computerOf = (session: string) => computers[SESSIONS.find(({ id }) => id === session)!.on];
  const told = toldAboutClaims({
    origin, wrong, savedSoFar: () => saved.length,
    isOwnHere: (session, at) => valueOf(claimsOf(computerOf(session).hub, project)).some((row) => keyOf(row) === keyOf(at) && row.session === session),
    unsent(session, spec, asked) {
      const waiting = new Set(hereOf(computerOf(session)).unsent.flatMap(({ marker, held }) => held ? [] : [marker]));
      return saved.slice(0, asked).filter((each) => each.session === session && each.spec === spec && waiting.has(each.marker));
    },
  });
  const isBusy = ({ id }: Session) => jobs.waiting().some(({ by }) => by === id);

  return {
    origin, jobs, computers, project, saved, wrong, told, pass, hereOf,
    now: () => now,
    // Every run has the same two files.
    newsBefore: new Map(hubs.map((hub) => [hub, valueOf(newestEvent(hub))])),
    async take(who: Session, phase: Phase, takeOver: boolean) {
      if (!isBusy(who)) await computers[who.on].take(who.id, phase, takeOver, told.takes(who.id, phase));
    },
    async release(who: Session, phase: Phase) {
      if (!isBusy(who)) await computers[who.on].release(who.id, phase, told.releases(who.id, phase));
    },
    save(who: Session, { spec, phase }: Phase, what: What) {
      const by = computers[who.on], actor = { ref: legacyClaudeRef(who.id), host: by.host }, n = saved.length + 1, text = `change ${n}`, commit = n.toString(16).padStart(40, "c");
      const about = what === "adds a task" ? { command: "task", args: { spec, phase, action: "add", texts: [text] } }
        : { command: "tick", args: { spec, phase, task: `${phase}.${what.task}`, evidence: `${commit} on origin/${what.branch}`, at: new Date(now).toISOString(), session: who.id, actor, tree: by.person, unpushed: true } };
      const change: SavedChange = { ...about, actor, facts: { ...actor, who: by.person, tree: by.person } };
      const outcome = by.save(change);
      if (outcome.kind !== "saved") return;
      const { marker } = hereOf(by).unsent.find(({ id }) => id === outcome.id)!;
      saved.push({ spec, phase, session: who.id, by, marker, what: what === "adds a task" ? { text } : { task: `${phase}.${what.task}`, commit } });
    },
    // The one a session's last tick is on, before that could go.
    rewriteBranch(who: Session) {
      const commits = saved.flatMap(({ session, what, marker }) => session === who.id && "commit" in what && !origin.has(marker) && !origin.commits.has(what.commit) ? [what.commit] : []);
      for (const commit of commits.slice(-1)) origin.rewritten.add(commit);
    },
    // Whoever is due first, until nobody waits for anything.
    async letRun() {
      for (let steps = 0; jobs.waiting().length > 0; steps++) {
        if (steps > 2_000) throw Error("it never comes to an end: " + jobs.waiting().map(({ by }) => by).join(", "));
        const [next] = jobs.waiting().toSorted((one, other) => due.get(one.id)! - due.get(other.id)!);
        await jobs.advance(next!.id);
      }
    },
  };
}
export type TwoPeople = ReturnType<typeof twoPeople>;
