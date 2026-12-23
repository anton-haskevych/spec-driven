import { startedJob } from "../../runtime/claude/worker-host";
import { sendThrough } from "../../runtime/gated-send";
import { momentsAgo, type ClaudeFacts, type CodexFacts } from "../../runtime/liveness";
import type { RuntimeId } from "../../runtime/sessions";
import type { HostReading, StartIdentity, WorkerHost } from "../../runtime/worker-host";
import type { Luck, Process } from "./processes";

// A session as it really is, whatever our rows say.
export interface Session {
  id: string;
  host: RuntimeId;
  title: string;
  cwd: string;
  life: "working" | "waits for a person" | "settled" | "died";
  createdAt: number;
  changedAt: number;
  // How often it was started or resumed.
  turns: number;
  // A person opened or resumed it, and no row accounts for that yet.
  byHand?: true;
  // The same, and it stays.
  resumed?: true;
  thread?: string;
}

export interface Sent {
  title: string;
  cwd: string;
  // A message to a session that is there already.
  wakes?: true;
}

// Accepted by the host and not there yet. It arrives within two minutes, also when its sender died.
interface OnItsWay extends Sent {
  acceptedAt: number;
  arrive(): Session;
}

export interface HostWorld {
  now(): number;
  kill(process: string): void;
  // Told the moment a host accepts a start or a message.
  accepted(by: Process, sent: Sent): void;
  reached(moment: string): void;
}

export function fakeHosts(world: HostWorld) {
  const sessions: Session[] = [];
  let onItsWay: OnItsWay[] = [];
  let arrivesWithin = 110_000;
  let made = 0;
  const alive = ({ life }: Session) => life === "working" || life === "waits for a person";

  function arrive(which: OnItsWay): Session {
    onItsWay = onItsWay.filter((each) => each !== which);
    return which.arrive();
  }

  // The answer of a send that was issued. A host that refuses starts nothing.
  function answer(which: OnItsWay, luck: Luck): Session | "refused" | "lost" {
    if (luck === "refused" && onItsWay.includes(which)) {
      onItsWay = onItsWay.filter((each) => each !== which);
      return "refused";
    }
    if (luck !== "good") return "lost";
    return onItsWay.includes(which) ? arrive(which) : sessions.findLast(({ title }) => title === which.title)!;
  }

  function send(self: Process, luck: Luck, sent: Omit<OnItsWay, "acceptedAt">) {
    const { promise, resolve } = Promise.withResolvers<OnItsWay>();
    if (luck === "dies") {
      world.reached("a process died between the save and the send");
      world.kill(self.id);
      return promise;
    }
    const which: OnItsWay = { ...sent, acceptedAt: world.now() };
    world.accepted(self, sent);
    onItsWay.push(which);
    resolve(which);
    return promise;
  }

  // What one process sees of a host.
  function hostFor(self: Process, name: RuntimeId): Omit<WorkerHost, "stop" | "lastWords"> {
    return {
      name,
      async start({ title, cwd }, gate) {
        const luck = await self.outside(`start ${title}`);
        if (luck === "refused") return { kind: "not-started", reason: "its host is not there" };
        const thread = name === "codex" ? { id: `t${++made}`, digest: "d" + made } : undefined;
        const identity: StartIdentity = { title, cwd, sentAt: new Date(world.now()).toISOString(), ...(thread && { thread }) };
        const sent = await sendThrough(gate, identity, () => send(self, luck, { title, cwd, arrive() {
          const now = world.now();
          const session: Session = { id: name === "codex" ? "codex-" + thread!.id : `c${++made}`, host: name, title, cwd, life: "working", turns: 1, createdAt: now, changedAt: now, ...(thread && { thread: thread.id }) };
          sessions.push(session);
          return session;
        } }));
        if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
        const which = await sent.reply;
        const result = answer(which, await self.outside(`answer to start ${title}`));
        if (result === "refused") return { kind: "not-started", reason: "its host refused" };
        return result === "lost" ? { kind: "uncertain", reason: "no answer" } : { kind: "started", worker: { id: result.id } };
      },
      async find(start, senderGone) {
        if (await self.outside(`find ${start.title}`) !== "good") return { kind: "unknown", reason: "its host didn't answer" };
        if (name === "claude") return startedJob(start, { of: readingOf, listed: listed(name) }, senderGone);
        const there = sessions.find(({ thread }) => thread === start.thread?.id);
        if (there) return { kind: "found", worker: { id: there.id } };
        return senderGone ? { kind: "absent" } : { kind: "unknown", reason: "its sender may still be at work" };
      },
      async list(known) {
        const luck = await self.outside(`list ${known.map(({ id }) => id).join()}`);
        return known.map(({ id }) => luck === "good" ? readingOf(id) : unreadable(id, name));
      },
      async send({ id, title }, _, gate) {
        const luck = await self.outside(`wake ${title}`);
        const asleep = sessions.find((session) => session.id === id);
        const turns = asleep?.turns;
        if (luck === "refused" || !asleep || alive(asleep)) return { kind: "not-delivered", reason: "it can't be woken" };
        const sent = await sendThrough(gate, { resume: true, turns: "", boundary: "", input: `m${++made}` }, () => send(self, luck, { title, cwd: asleep.cwd, wakes: true, arrive() {
          // It lived again meanwhile and ended again. Then this counts like a person's resume: nobody expects it any more.
          Object.assign(asleep, { life: "working", changedAt: world.now(), ...(asleep.turns !== turns && { byHand: true }) });
          asleep.turns++;
          return asleep;
        } }));
        if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
        const which = await sent.reply;
        const result = answer(which, await self.outside(`answer to wake ${title}`));
        if (result === "refused") return { kind: "not-delivered", reason: "its host refused" };
        return result === "lost" ? { kind: "uncertain", reason: "no answer" } : { kind: "delivered" };
      },
      // Like Claude: it can say that a message arrived, never that it didn't.
      async findSend({ id }) {
        await self.outside(`find the message to ${id}`);
        const session = sessions.find((each) => each.id === id);
        return session && alive(session) ? { kind: "found" } : { kind: "unknown", reason: "its conversation does not show it" };
      },
    };
  }

  const listed = (host: RuntimeId) => sessions.filter((session) => session.host === host).map(({ id }) => readingOf(id));

  function readingOf(id: string): HostReading {
    const session = sessions.find((each) => each.id === id);
    if (!session) return { id, facts: { runtime: "claude", job: "none", process: "none", justSent: false } };
    const { title, cwd, createdAt } = session;
    return { id, title, cwd, sessionId: id, createdAt: new Date(createdAt).toISOString(), facts: factsOf(session) };
  }

  function factsOf(session: Session): ClaudeFacts | CodexFacts {
    if (session.host === "codex") return alive(session) ? { runtime: "codex", turn: "running" } : { runtime: "codex", turn: "finished", shutdown: "verified" };
    const justSent = momentsAgo(new Date(session.changedAt).toISOString(), new Date(world.now()));
    return { runtime: "claude", job: session.life === "settled" ? "settled" : "open", process: alive(session) ? "live" : "gone", justSent };
  }

  return {
    sessions, alive, hostFor, arrive,
    onItsWay: () => onItsWay,
    // Against everything we count on.
    arriveAfter(ms: number) { arrivesWithin = ms; },
    restart() {
      onItsWay = [];
      for (const session of sessions) if (alive(session)) session.life = "died";
    },
    // Whatever has been on its way for long arrives, whether anybody waits for it or not.
    arriveOverdue() {
      for (const which of onItsWay) if (world.now() - which.acceptedAt >= arrivesWithin) arrive(which);
    },
  };
}
export type FakeHosts = ReturnType<typeof fakeHosts>;

function unreadable(id: string, runtime: RuntimeId): HostReading {
  const unread = "its host didn't answer";
  return { id, facts: runtime === "codex" ? { runtime, turn: { unread } } : { runtime, job: { unread }, process: { unread }, justSent: false } };
}
