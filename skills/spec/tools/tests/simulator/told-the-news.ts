import { sessionOfPath } from "../../record/git-history";
import { NEWS_TAG } from "../../sessions/news";
import { readLine } from "./news-lines";
import type { Phase, SharedOrigin } from "./shared-origin";
import { concerns, factsAt, type Facts } from "./what-concerns";

// What sessions know, by the plan they read and the lines their hooks printed. It is held against origin, never against
// what the hub keeps about them.

interface Mind {
  phase?: Phase["phase"];
  // The board up to which it knows what it did itself, and the one of the news that was last saved.
  at: string;
  savedAt: string;
  // By fact what it takes it for. More than one after it did, read or was told something that no hook saved yet: when that is
  // taken back at once, things are as it last heard, and nobody tells it.
  knows: Map<string, Set<string>>;
  // What concerned it when news was last saved. A need that is new counts as open.
  followed: ReadonlySet<string>;
  // Something was printed and maybe not saved.
  mayRepeat: boolean;
  looks: number;
  // Nobody can say any more who did what until then.
  nameless?: { since: "heard only after a rebuild" | "heard after old events were dropped" };
  // The phase it was told is its own.
  holds?: Phase["phase"];
  notKept: number;
}

interface Commit { before: Facts; after: Facts; session: string | undefined; person: string; about: readonly string[] }

// What the random orders have to reach. Without that a green run says nothing.
export const MOMENTS = ["died before it printed", "died before it saved", "a change between listening and reading", "heard only after a rebuild", "heard after old events were dropped",
  "its own change stayed quiet", "a need that ended", "lost its phase", "an own change was not kept"] as const;
export type Moment = (typeof MOMENTS)[number];

export function toldTheNews(origin: SharedOrigin, reached: Set<Moment>) {
  const minds = new Map<string, Mind>(), wrong: string[] = [], lines: string[] = [], known = new Map<string, Facts>(), first = origin.record.tip!;
  // Sessions whose claim went since they took it, and everybody who ever had one.
  const lost = new Set<string>(), holders = new Set<string>();
  origin.replaced = origin.freed = ({ claim }) => void lost.add(claim.sessionId);
  origin.arrived = ({ claim }) => void lost.delete(claim.sessionId);

  const facts = (sha: string) => known.get(sha) ?? known.set(sha, factsAt(origin.record.filesAt(sha))).get(sha)!;
  // Oldest first. Undefined: `to` is older than `from`.
  function commits(from: string, to: string): Commit[] | undefined {
    const found: Commit[] = [];
    for (let sha = to; sha !== from;) {
      const { parent, files, message } = origin.record.commits.get(sha)!;
      if (parent === undefined) return undefined;
      const before = origin.record.filesAt(parent), paths = [...files.keys()].filter((path) => files.get(path) !== before.get(path));
      found.unshift({ before: facts(parent), after: facts(sha), session: paths.flatMap(sessionOfPath)[0], person: /^Person: (.+)$/m.exec(message)?.[1] ?? "anton",
        about: paths.flatMap((path) => /^specs\/(\w+)\/(?:phases\/(\w+))?/.exec(path)?.slice(1).filter(Boolean).join(" ") ?? []) });
      sha = parent;
    }
    return found;
  }

  const learns = ({ knows }: Mind, fact: string, is: string) => void (knows.get(fact) ?? knows.set(fact, new Set()).get(fact)!).add(is);

  // What it did itself it knows without being told.
  function learnsOwn(session: string, mind: Mind, to: string) {
    for (const { before, after, session: by } of commits(mind.at, to) ?? []) if (by === session) for (const [fact, is] of after) {
      const had = before.get(fact);
      if (had === is || (had !== undefined && !mind.knows.get(fact)?.has(had))) continue;
      learns(mind, fact, is);
      reached.add("its own change stayed quiet");
    }
    mind.at = to;
  }

  // What it should have been told by now.
  function missedBy(mind: Mind, now: Facts): string[] {
    return [...now].flatMap(([fact, is]) => {
      if (!concerns(fact, now, mind.phase)) return [];
      // The plan of a phase that it needs again is not told, and neither is that such a phase is still open.
      if (!mind.followed.has(fact) && !fact.includes(" alpha ") && (fact.startsWith("words") || is === "open")) return [];
      const known = mind.knows.get(fact);
      return known?.has(is) ? [] : [`believes that ${fact} is "${[...known ?? []]}", and it is "${is}"`];
    });
  }

  return {
    wrong, lines, minds,
    // It says what it works on. `at`: the board the hub has.
    listens(session: string, at: string) {
      if (!minds.has(session)) minds.set(session, { at, savedAt: at, knows: new Map(), followed: new Set(facts(at).keys()), mayRepeat: false, looks: 0, notKept: 0 });
    },
    reads(session: string, at: string, phase: Phase["phase"] | undefined) {
      const mind = minds.get(session)!;
      if (mind.savedAt !== at) reached.add("a change between listening and reading");
      if (!mind.knows.size) mind.at = at;
      for (const [fact, is] of facts(at)) learns(mind, fact, is);
      mind.mayRepeat = true;
      if (phase !== undefined) mind.phase = phase;
    },
    takes(session: string, phase: Phase["phase"]) {
      const mind = minds.get(session)!;
      mind.phase = mind.holds = phase;
      // That is what this computer knows. Somebody can have it by now, and then it hears so.
      const there = origin.holderOf({ spec: "alpha", phase })?.claim.sessionId;
      if (there === session) lost.delete(session);
      else if (there !== undefined) lost.add(session);
      // Here they give it to each other before origin hears of either.
      for (const [other, { holds }] of minds) if (other !== session && holds === phase) lost.add(other);
      holders.add("anton");
    },
    leaves(session: string, phase: string) {
      const mind = minds.get(session)!;
      if (mind.phase === phase) delete mind.phase;
      delete mind.holds;
    },
    // Whoever has it here and didn't get it to origin yet is too late.
    takenBy(person: string, phase: string) {
      holders.add(person);
      for (const [session, { holds }] of minds) if (holds === phase) lost.add(session);
    },
    // From now on nobody can say who did what before.
    forgetsNames(since: NonNullable<Mind["nameless"]>["since"]) {
      for (const mind of minds.values()) [mind.mayRepeat, mind.nameless] = [true, { since }];
    },
    // A hook of the session looked at the hub, which had this board. `isAlone`: no other hook of it is still at work.
    looks(session: string, at: string, text: string | undefined, isAlone: boolean) {
      const mind = minds.get(session)!, look = ++mind.looks, now = facts(at), since = commits(mind.savedAt, at) ?? [], { nameless, mayRepeat } = mind;
      const say = (what: string) => void wrong.push(`${session} ${what}${text ? `, after "${text}"` : ""}`);
      // Whoever is late brings nothing new.
      const isLate = () => commits(mind.at, at) === undefined;
      if (text && nameless) reached.add(nameless.since);
      if (!isLate()) learnsOwn(session, mind, at);
      mind.mayRepeat = true;

      function hears(line: string) {
        const said = readLine(line, now);
        lines.push(line);
        if ("wrong" in said) say(said.wrong);
        else if ("notKept" in said) {
          reached.add("an own change was not kept");
          mind.notKept++;
        } else if ("replaced" in said) {
          const { replaced: fact, theirs, who } = said, all = commits(first, at) ?? [];
          const own = all.findLastIndex((commit) => commit.session === session && commit.before.get(fact) === theirs && commit.after.get(fact) !== theirs);
          const made = all.slice(0, Math.max(own, 0)).findLast((commit) => commit.after.get(fact) === theirs && commit.before.get(fact) !== theirs);
          if (made?.person !== who) say("heard that it replaced something, and it didn't");
        } else if ("lost" in said) {
          if (said.to && !holders.has(said.to)) say("heard of somebody who never had it");
          if (mind.holds !== said.lost) return;
          if (!lost.has(session)) say("still has its phase");
          reached.add("lost its phase");
          delete mind.holds;
        } else {
          if (!said.facts.some((fact) => concerns(fact, now, mind.phase))) say("was told what doesn't concern it");
          if (!mayRepeat && !nameless && !isLate() && !since.some((commit) => commit.session !== session)) say("was told, and nobody else did anything");
          if (said.by && !mayRepeat && !nameless) checkNames(said.by);
          for (const fact of said.facts) learns(mind, fact, now.get(fact)!);
        }
      }
      // Names stand for what was done there since it last heard.
      function checkNames({ names, about }: { names: string | undefined; about: readonly string[] }) {
        const there = new Set(since.filter((commit) => about.some((each) => commit.about.includes(each))).map((commit) => commit.session === session ? "this session" : commit.person));
        if (!names?.split(/, | and /).every((name) => there.has(name))) say(`heard that ${names ?? "nobody"} did it, and it was ${[...there]}`);
      }

      return {
        prints: () => text?.slice(NEWS_TAG.length).trim().split(/^- /m).map((line) => line.trim()).filter(Boolean).forEach(hears),
        saves() {
          if (isLate()) return;
          missedBy(mind, now).forEach(say);
          // Of two hooks at once only the faster one saves.
          const isSaved = isAlone && look === mind.looks, before = mind.followed;
          // What doesn't concern it now is kept with the rest, and is no news when it does later.
          for (const [fact, is] of now) if ((isSaved || !concerns(fact, now, mind.phase)) && (fact.includes(" alpha") || concerns(fact, now, undefined))) mind.knows.set(fact, new Set([is]));
          mind.followed = new Set([...now.keys()].filter((fact) => concerns(fact, now, mind.phase)));
          if ([...before].some((fact) => fact.includes(" beta ") && !mind.followed.has(fact))) reached.add("a need that ended");
          // With nothing new on the board its place among the events stays where it was.
          if (at !== mind.savedAt && mind.nameless === nameless) delete mind.nameless;
          [mind.savedAt, mind.mayRepeat] = [at, !isSaved];
        },
      };
    },
  };
}
