import type { SharedOrigin } from "./shared-origin";

// What sessions were told about their claims, by the lines the real commands print. It has to be so on their computer at once,
// and on origin once it was sent, unless they hear otherwise.

export const keyOf = ({ spec, phase }: { spec: string; phase: string }) => `${spec}/${phase}`;
type At = { spec: string; phase: string };
type Heard = "theirs" | "not theirs" | "given back"
  // It goes by itself once their work is on origin.
  | "going"
  // Nothing yet, or that nobody knows.
  | "open";

const GOES_BY_ITSELF = "goes back by itself";

interface Around {
  origin: SharedOrigin;
  wrong: string[];
  // Whether the hub of this session says that the phase is its own.
  isOwnHere(session: string, at: At): boolean;
  // The changes of a session about a spec that its computer has still to send, without those that wait for a release.
  // `asked`: only of the first so many.
  unsent(session: string, spec: string, asked?: number): { marker: string }[];
  savedSoFar(): number;
  // Whether a session that lost a phase was told so, or is with its next step. It follows one phase, the last it took.
  hears(session: string, at: At): boolean;
}

export function toldAboutClaims({ origin, wrong, isOwnHere, unsent, savedSoFar, hears }: Around) {
  // The commit of a claim that a session was told is theirs, until they give it back or somebody takes it over.
  const theirs = new Map<string, { session: string; sha: string }>();
  // By phase and session, the last word.
  const heard = new Map<string, Heard>();
  // How much was saved when a session last asked to give a phase back.
  const askedAt = new Map<string, number>();
  // The commits that were on their way then.
  const leaving = new Map<string, readonly string[]>();
  const isSafe = (sha: string) => [...origin.branches.values(), ...[...origin.copies.values()].map(({ commits }) => commits)].some((commits) => commits.includes(sha));

  // Claims whose delete got no answer. It can still arrive, also when their session takes the phase again meanwhile.
  const maybeGone = new Set<string>();

  // From the moment a command runs, the claim can go before anybody hears it.
  function setAside(session: string, at: At) {
    const had = theirs.get(keyOf(at));
    if (had?.session !== session) return undefined;
    theirs.delete(keyOf(at));
    return had;
  }

  // Its line said that it is theirs before it was here.
  origin.arrived = ({ claim, sha }) => { if (heard.get(`${keyOf(claim)}/${claim.sessionId}`) === "theirs") theirs.set(keyOf(claim), { session: claim.sessionId, sha }); };
  origin.replaced = ({ claim, sha }) => { if (theirs.get(keyOf(claim))?.sha === sha) theirs.delete(keyOf(claim)); };
  // Whoever finds the phase free must see all of its last holder's work. A release that holds alpha keeps others out anyway.
  origin.freed = ({ claim }) => {
    const { sessionId, takenFrom, spec } = claim, name = `${keyOf(claim)}/${sessionId}`, last = heard.get(name);
    // The release came first.
    if (last === "theirs" && spec === "alpha" && origin.isHeld()) theirs.delete(keyOf(claim));
    if (takenFrom && takenFrom !== sessionId && last === "not theirs") wrong.push(`${takenFrom} lost ${keyOf(claim)} to a claim that nobody wanted`);
    if (last === "going") wrong.push(...(leaving.get(name) ?? []).filter((sha) => !isSafe(sha)).map((sha) => `${keyOf(claim)} is free, and ${sha} is not on origin`));
    if ((last === "theirs" || last === "going") && !(spec === "alpha" && origin.isHeld()) && unsent(sessionId, spec, askedAt.get(name)).some(({ marker }) => !origin.has(marker))) wrong.push(`${keyOf(claim)} is free, and a change of ${sessionId} is not on the board`);
  };

  return {
    lastWord: (session: string, at: At) => heard.get(`${keyOf(at)}/${session}`),
    // Called when the command starts. Answers with who reads its line.
    takes(session: string, at: At): (line: string) => void {
      const key = keyOf(at), name = `${key}/${session}`, isNew = !["theirs", "open"].includes(heard.get(name) ?? ""), had = setAside(session, at);
      if (isNew) heard.set(name, "open");
      return (line) => {
        const there = origin.holderOf(at), isOpen = line.includes("Your claim stays");
        if (line.startsWith("claim: ")) {
          heard.set(name, "theirs");
          if (there?.claim.sessionId === session) {
            if (!maybeGone.has(there.sha)) theirs.set(key, { session, sha: there.sha });
          }
          // It is on its way, or another computer took it over and this one hears that later.
          if (!isOwnHere(session, at)) wrong.push(`${session} was told "${line}", and its computer says otherwise`);
        } else if (line.includes(GOES_BY_ITSELF) || line.includes("claim: released")) {
          askedAt.set(name, savedSoFar());
          heard.set(name, line.includes(GOES_BY_ITSELF) ? "going" : "given back");
        }
        // An earlier claim that nobody knew about can still turn up.
        else if (isNew && !isOpen) heard.set(name, "not theirs");
        else if (had && isOpen && there?.sha === had.sha) theirs.set(key, had);
      };
    },
    releases(session: string, at: At, commits: readonly string[] = []): (line: string) => void {
      const key = keyOf(at), had = setAside(session, at);
      // Asked twice, the first ones still have to go.
      leaving.set(`${key}/${session}`, [...heard.get(`${key}/${session}`) === "going" ? leaving.get(`${key}/${session}`) ?? [] : [], ...commits]);
      askedAt.set(`${key}/${session}`, savedSoFar());
      return (line) => {
        const goes = line.includes(GOES_BY_ITSELF), isDone = line.startsWith("claim: ") && !goes, there = origin.holderOf(at), isThere = had !== undefined && there?.sha === had.sha;
        if (goes) heard.set(`${key}/${session}`, "going");
        if (isDone) heard.set(`${key}/${session}`, "given back");
        if (isDone && isThere) wrong.push(`${session} was told that ${key} is free, and origin still has the claim`);
        // Origin was asked. The session is told to release it again.
        if (!goes && there?.claim.sessionId === session) maybeGone.add(there.sha);
      };
    },
    problems: (): string[] => [...theirs].filter(([key, { sha }]) => origin.claims.refs.get(key)?.sha !== sha).map(([key, { session }]) => `${session} was told that ${key} is theirs, and the claim is gone`),
    // Once everything has come to rest: whoever still believes in a claim has it, or can read who has it now.
    lostInSilence: (): string[] => [...heard].filter(([, last]) => last === "theirs").flatMap(([name]) => {
      const [spec = "", phase = "", session = ""] = name.split("/"), at = { spec, phase }, holder = origin.holderOf(at)?.claim.sessionId;
      if (holder === session) return [];
      return isOwnHere(session, at) ? [`${session} believes that ${keyOf(at)} is theirs, and origin says ${holder ?? "nobody"}`]
        : holder || hears(session, at) ? [] : [`${session} lost ${keyOf(at)} and nobody told them`];
    }),
    leftBehind: (): string[] => [...origin.claims.refs].filter(([key, { claim }]) => ["not theirs", "given back", "going"].includes(heard.get(`${key}/${claim.sessionId}`) ?? "")
      // Its folder was deleted before they left. The phase stays taken, so nobody builds on what isn't there.
      && (leaving.get(`${key}/${claim.sessionId}`) ?? []).every(isSafe)).map(([key, { claim }]) => `${claim.sessionId} has ${key} and was told that it has not`),
  };
}
