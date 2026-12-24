import type { SharedOrigin } from "./shared-origin";

// What sessions were told about their claims, by the lines the real commands print. It has to be so on origin.

export const keyOf = ({ spec, phase }: { spec: string; phase: string }) => `${spec}/${phase}`;
type At = { spec: string; phase: string };
type Heard = "theirs" | "not theirs" | "given back"
  // Nothing yet, or that nobody knows.
  | "open";

const STAYS_FOR_CHANGES = "not on the board yet";

interface Around {
  origin: SharedOrigin;
  wrong: string[];
  // Whether the hub of this session says that the phase is its own.
  isOwnHere(session: string, at: At): boolean;
  // The changes of a session about a spec that its computer has still to send, without those that wait for a release.
  // `asked`: only of the first so many.
  unsent(session: string, spec: string, asked?: number): { marker: string }[];
  savedSoFar(): number;
}

export function toldAboutClaims({ origin, wrong, isOwnHere, unsent, savedSoFar }: Around) {
  // The commit of a claim that a session was told is theirs, until they give it back or somebody takes it over.
  const theirs = new Map<string, { session: string; sha: string }>();
  // By phase and session, the last word.
  const heard = new Map<string, Heard>();
  // How much was saved when a session last asked to give a phase back.
  const askedAt = new Map<string, number>();

  // Claims whose delete got no answer. It can still arrive, also when their session takes the phase again meanwhile.
  const maybeGone = new Set<string>();

  // From the moment a command runs, the claim can go before anybody hears it.
  function setAside(session: string, at: At) {
    const had = theirs.get(keyOf(at));
    if (had?.session !== session) return undefined;
    theirs.delete(keyOf(at));
    return had;
  }

  origin.replaced = ({ claim, sha }) => { if (theirs.get(keyOf(claim))?.sha === sha) theirs.delete(keyOf(claim)); };
  // Whoever finds the phase free must see all of its last holder's work. A release that holds alpha keeps others out anyway.
  origin.freed = ({ claim }) => {
    const { sessionId, takenFrom, spec } = claim, name = `${keyOf(claim)}/${sessionId}`, last = heard.get(name);
    if (takenFrom && takenFrom !== sessionId && last === "not theirs") wrong.push(`${takenFrom} lost ${keyOf(claim)} to a claim that nobody wanted`);
    if (last === "theirs" && !(spec === "alpha" && origin.isHeld()) && unsent(sessionId, spec, askedAt.get(name)).some(({ marker }) => !origin.has(marker))) wrong.push(`${keyOf(claim)} is free, and a change of ${sessionId} is not on the board`);
  };

  return {
    // Called when the command starts. Answers with who reads its line.
    takes(session: string, at: At): (line: string) => void {
      const key = keyOf(at), name = `${key}/${session}`, isNew = !["theirs", "open"].includes(heard.get(name) ?? ""), had = setAside(session, at);
      if (isNew) heard.set(name, "open");
      return (line) => {
        const there = origin.holderOf(at), isOpen = line.includes("Don't know yet") || line.includes("Your claim stays");
        if (line.startsWith("claim: ")) {
          heard.set(name, "theirs");
          if (there?.claim.sessionId === session) {
            if (!maybeGone.has(there.sha)) theirs.set(key, { session, sha: there.sha });
          }
          // Another computer took it over a moment ago, and this one hears it with its next look.
          else if (!line.includes("already yours") || !isOwnHere(session, at)) wrong.push(`${session} was told "${line}", and origin has no such claim`);
        } else if (line.includes("The claim was taken back") || line.includes("It is taken back by itself")) heard.set(name, "not theirs");
        else if (line.includes("The claim is still there")) heard.set(name, "open");
        // An earlier claim that nobody knew about can still turn up.
        else if (isNew && !isOpen) heard.set(name, "not theirs");
        else if (had && isOpen && there?.sha === had.sha) theirs.set(key, had);
      };
    },
    releases(session: string, at: At): (line: string) => void {
      const key = keyOf(at), had = setAside(session, at);
      askedAt.set(`${key}/${session}`, savedSoFar());
      return (line) => {
        const isDone = line.startsWith("claim: "), there = origin.holderOf(at), isThere = had !== undefined && there?.sha === had.sha, waits = line.includes(STAYS_FOR_CHANGES);
        if (isDone) heard.set(`${key}/${session}`, "given back");
        if (isDone && isThere) wrong.push(`${session} was told that ${key} is free, and origin still has the claim`);
        if (waits && !unsent(session, at.spec).length) wrong.push(`${session} can't give ${key} back, and only the release holds its changes`);
        if (waits && isThere) theirs.set(key, had);
        // Origin was asked. The session is told to release it again.
        else if (there?.claim.sessionId === session) maybeGone.add(there.sha);
      };
    },
    problems: (): string[] => [...theirs].filter(([key, { sha }]) => origin.claims.refs.get(key)?.sha !== sha).map(([key, { session }]) => `${session} was told that ${key} is theirs, and the claim is gone`),
    // Once everything has come to rest.
    leftBehind: (): string[] => [...origin.claims.refs].filter(([key, { claim }]) => ["not theirs", "given back"].includes(heard.get(`${key}/${claim.sessionId}`) ?? "")).map(([key, { claim }]) => `${claim.sessionId} has ${key} and was told that it has not`),
  };
}
