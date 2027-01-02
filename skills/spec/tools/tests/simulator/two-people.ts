import { claimsOf } from "../../claims/claim-store";
import { newestEvent } from "../../hub/events";
import { read, type Hub } from "../../hub/open";
import { confirmedIn } from "../../record/confirmed";
import { isSomethingLeft } from "../../record/sending-turn";
import { unsentIn, type SavedChange } from "../../record/unsent";
import { listenerIn } from "../../sessions/listeners";
import { legacyClaudeRef } from "../../sessions/own";
import { valueOf } from "../hub-fixture";
import { personsComputer, type PersonsComputer } from "./persons-computer";
import { sharedOrigin, type Phase } from "./shared-origin";
import { keyOf, toldAboutClaims } from "./told-about-claims";
import { turns } from "./turns";

export const SESSIONS = [{ id: "a", on: 0 }, { id: "b", on: 0 }, { id: "c", on: 1 }] as const;
export type Session = (typeof SESSIONS)[number];
export type What = { task: string; branch: string } | "adds a task";

export interface Saved extends Phase { session: string; by: PersonsComputer; marker: string; what: { task: string; commit: string } | { text: string } }

// Two people at work on the same two specs, with one origin between their computers. What they save, take and give back goes
// through the real code, one process at a time.
export function twoPeople(hubs: readonly [Hub, Hub], folder: string, project: string, board?: Record<string, unknown>) {
  const { jobs, pass, now, wait, letRun } = turns();
  const origin = sharedOrigin(now, board), saved: Saved[] = [], wrong: string[] = [];
  const around = { origin, jobs, project, folder, wait, now };
  const computers = [personsComputer(around, "anton", hubs[0], ["a", "b"]), personsComputer(around, "taras", hubs[1], ["c"])] as const;
  const hereOf = ({ hub }: PersonsComputer) => valueOf(read(hub, (db) => ({ confirmed: confirmedIn(db, project), unsent: unsentIn(db, project), isLeft: isSomethingLeft(db, project, now()) })));
  const computerOf = (session: string) => computers[SESSIONS.find(({ id }) => id === session)!.on];
  const ownHere = (session: string, at: { spec: string; phase: string }) => valueOf(claimsOf(computerOf(session).hub, project)).find((row) => keyOf(row) === keyOf(at) && row.session === session);
  const told = toldAboutClaims({
    origin, wrong, savedSoFar: () => saved.length,
    hears: (session, { spec, phase }) => valueOf(read(computerOf(session).hub, (db) => {
      if (db.query("SELECT 1 FROM events WHERE project = ? AND kind = 'claim-lost' AND to_session = ? AND spec = ? AND phase = ?").get(project, session, spec, phase)) return true;
      const listener = listenerIn(db, session), follows = listener?.project === project && listener.spec === spec && listener.phase === phase;
      return !follows || listener.told?.heard.holder === session;
    })),
    isOwnHere: (session, at) => ownHere(session, at) !== undefined,
    isOnItsWay: (session, at) => ownHere(session, at)?.unsent === true,
    unsent(session, spec, asked) {
      const waiting = new Set(hereOf(computerOf(session)).unsent.flatMap(({ marker, held }) => held ? [] : [marker]));
      return saved.slice(0, asked).filter((each) => each.session === session && each.spec === spec && waiting.has(each.marker));
    },
  });
  const isBusy = ({ id }: Session) => jobs.waiting().some(({ by }) => by === id);

  return {
    origin, jobs, computers, project, saved, wrong, told, pass, now, letRun, hereOf,
    // Every run has the same two files.
    newsBefore: new Map(hubs.map((hub) => [hub, valueOf(newestEvent(hub))])),
    // The one of the branch that two people share. Without a state it is closed. As on GitHub, one that is over stays in the
    // list, and the next one gets a number of its own. That one needs a branch that has the last merge.
    openPr(state: "draft" | "in review" | "merged" | undefined) {
      const over = origin.pulls.filter((pull) => pull.state !== "OPEN"), open = origin.pulls.find((pull) => pull.state === "OPEN");
      const merge = over.findLast((pull) => pull.state === "MERGED")?.mergeCommit, number = open?.number ?? (over.at(-1)?.number ?? 6) + 1;
      if (!state) {
        if (open) origin.pulls = [...over, { ...open, state: "CLOSED" }];
        return;
      }
      if (merge && !origin.branches.get("feat/alpha")?.includes(merge.oid)) return;
      const next = { number, headRefName: "feat/alpha", baseRefName: "main", isDraft: state === "draft" };
      origin.pulls = [...over, state === "merged" ? { ...next, state: "MERGED", mergeCommit: { oid: `merge${number}` } } : { ...next, state: "OPEN" }];
    },
    async take(who: Session, phase: Phase, takeOver: boolean) {
      if (!isBusy(who)) await computers[who.on].take(who.id, phase, takeOver, told.takes(who.id, phase));
    },
    async release(who: Session, phase: Phase) {
      if (!isBusy(who)) await computers[who.on].release(who.id, phase, told.releases(who.id, phase));
    },
    async close(who: Session, phase: Phase) {
      if (isBusy(who)) return;
      const { folders } = computers[who.on], open = folders.leaving(who.id, phase);
      await computers[who.on].close(who.id, phase, open.at(-1), told.releases(who.id, phase, open));
    },
    save(who: Session, { spec, phase }: Phase, what: What) {
      const by = computers[who.on], actor = { ref: legacyClaudeRef(who.id), host: by.host }, n = saved.length + 1, text = `change ${n}`, commit = n.toString(16).padStart(40, "c");
      const about = what === "adds a task" ? { command: "task", args: { spec, phase, action: "add", texts: [text] } }
        : { command: "tick", args: { spec, phase, task: `${phase}.${what.task}`, evidence: `${commit} on origin/${what.branch}`, at: new Date(now()).toISOString(), session: who.id, actor, tree: by.person, unpushed: true } };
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
  };
}
export type TwoPeople = ReturnType<typeof twoPeople>;
