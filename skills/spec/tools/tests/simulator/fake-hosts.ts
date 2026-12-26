import { startedJob } from "../../runtime/claude/worker-host";
import { sendThrough } from "../../runtime/gated-send";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import type { Entrant } from "../../crew/rules/entering";
import { momentsAgo, type ClaudeFacts, type CodexFacts } from "../../runtime/liveness";
import type { RuntimeId } from "../../runtime/sessions";
import type { HostKey, HostReading, StartIdentity, WorkerHost } from "../../runtime/worker-host";
import { cloudFor } from "./cloud";
import type { CloudWorld } from "./cloud-world";
import type { Luck, Process } from "./processes";

// A session as it really is, whatever our rows say.
export interface Session {
  id: string;
  host: HostKey;
  title: string;
  cwd: string;
  // "idle": it handed off and stays open. Its host never says that this job is done.
  life: "working" | "idle" | "settled" | "died";
  createdAt: number;
  changedAt: number;
  // How often it was started or resumed.
  turns: number;
  // A person opened or resumed it, and no row accounts for that yet.
  byHand?: true;
  // The processes that may have looked at it before that, and can still save what they saw.
  lookedBefore?: string[];
  // The same, and it stays.
  resumed?: true;
  // It gave its phase back and goes on with something else.
  gaveBack?: true;
  // It took the claim of somebody who runs, and the rows don't know yet.
  halfWay?: { from: Worker; by: Entrant; sha: string };
  // The turn in which it took the claim that it still has. Whoever wakes later has to look for it again.
  claimedIn?: number;
  thread?: string;
  // When a message last woke it, and when it had ended before that.
  woken?: { at: number; endedAt: number };
  // The messages it saw.
  told: string[];
}

// Claude answers a start with the first part of the id. Everybody else says all of it.
const shortId = ({ id, host }: Session) => host === "claude" ? id.split("-")[0]! : id;
export const names = (known: string | undefined, id: string) => known !== undefined && (known === id || id.startsWith(known + "-"));

export interface Sent {
  title: string;
  cwd: string;
  // A message to a session that is there already, asleep or at work.
  wakes?: true;
  tells?: true;
}

// Accepted by the host and not there yet. It arrives within two minutes, also when its sender died.
interface OnItsWay extends Sent {
  acceptedAt: number;
  // Of a message.
  input?: string;
  arrive(at: number): Session;
}

export interface HostWorld {
  now(): number;
  kill(process: string): void;
  // Told the moment a host accepts a start or a message.
  accepted(by: Process, sent: Sent): void;
  reached(moment: string): void;
  cloud(): CloudWorld;
  runs(): readonly CrewRun[];
}

export type SeenHost = Omit<WorkerHost, "stop" | "lastWords">;

export function fakeHosts(world: HostWorld) {
  const sessions: Session[] = [];
  let onItsWay: OnItsWay[] = [];
  // Its job file lags behind as well, and after two minutes nobody expects it any more.
  let arrivesWithin = 100_000;
  let made = 0;
  const find = (known: string) => sessions.find(({ id }) => names(known, id));
  const alive = ({ life }: Session) => life === "working";
  // For a moment after a message woke it, its job file is still the one from before.
  const LAGS_MS = 15_000;

  function arrive(which: OnItsWay, at = world.now()): Session {
    onItsWay = onItsWay.filter((each) => each !== which);
    return which.arrive(at);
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
  function hostFor(self: Process, name: RuntimeId): SeenHost {
        return {
      name,
      async start({ title, cwd }, gate) {
        const luck = await self.outside(`start ${title}`);
        if (luck === "refused") return { kind: "not-started", reason: "its host is not there" };
        const thread = name === "codex" ? { id: `t${++made}`, digest: "d" + made } : undefined;
        const identity: StartIdentity = { title, cwd, sentAt: new Date(world.now()).toISOString(), ...(thread && { thread }) };
        const sent = await sendThrough(gate, identity, () => send(self, luck, { title, cwd, arrive(now) {
          const session: Session = { id: name === "codex" ? "codex-" + thread!.id : `c${String(++made).padStart(7, "0")}-claude`, host: name, title, cwd, life: "working", told: [], turns: 1, createdAt: now, changedAt: now, ...(thread && { thread: thread.id }) };
          sessions.push(session);
          return session;
        } }));
        if ("refused" in sent) return { kind: "not-started", reason: sent.refused };
        const which = await sent.reply;
        const result = answer(which, await self.outside(`answer to start ${title}`));
        if (result === "refused") return { kind: "not-started", reason: "its host refused" };
        return result === "lost" ? { kind: "uncertain", reason: "no answer" } : { kind: "started", worker: { id: shortId(result) } };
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
      async send({ id, title }, { resume }, gate) {
        const luck = await self.outside(`wake ${title}`);
        const session = find(id);
        const turns = session?.turns;
        const runs = session !== undefined && alive(session);
        // Claude can only wake one that ended.
        if (luck === "refused" || !session || (runs ? name === "claude" : !resume)) return { kind: "not-delivered", reason: "it can't be told" };
        const input = `m${++made}`;
        const sent = await sendThrough(gate, { resume, turns: "", boundary: "", input }, () => send(self, luck, { title, cwd: session.cwd, input, ...(runs ? { tells: true } : { wakes: true }), arrive(at) {
          if (runs && alive(session)) session.told.push(input);
          if (runs) return session;
          // It lived again meanwhile and ended again. Then this counts like a person's resume: nobody expects it any more.
          Object.assign(session, { life: "working", woken: { at, endedAt: session.changedAt }, changedAt: at, ...(session.turns !== turns && { byHand: true }) });
          session.told.push(input);
          session.turns++;
          return session;
        } }));
        if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
        const which = await sent.reply;
        const result = answer(which, await self.outside(`answer to wake ${title}`));
        if (result === "refused") return { kind: "not-delivered", reason: "its host refused" };
        return result === "lost" ? { kind: "uncertain", reason: "no answer" } : { kind: "delivered" };
      },
      // Claude can say that a message arrived, never that it didn't.
      async findSend({ id }, { input }) {
        const luck = await self.outside(`find the message to ${id}`);
        if (luck !== "good") return { kind: "unknown", reason: "its host didn't answer" };
        if (find(id)?.told.includes(input)) return { kind: "found" };
        return name === "codex" ? { kind: "absent" } : { kind: "unknown", reason: "its conversation does not show it" };
      },
    };
  }

  const listed = (host: RuntimeId) => sessions.filter((session) => session.host === host).map(({ id }) => readingOf(id));

  function readingOf(known: string): HostReading {
    const session = find(known);
    if (!session) return { id: known, facts: { runtime: "claude", job: "none", process: "none", justSent: false } };
    const { title, cwd, createdAt, host, woken } = session;
    const lags = host === "claude" && woken !== undefined && alive(session) && world.now() - woken.at < LAGS_MS;
    const changedAt = lags ? woken.endedAt : session.changedAt;
    return { id: shortId(session), title, cwd, sessionId: session.id, createdAt: isoTime(createdAt), changedAt: isoTime(changedAt),
      facts: lags ? { runtime: "claude", job: "settled", process: "gone", justSent: false } : factsOf(session) };
  }

  const isoTime = (at: number) => new Date(at).toISOString();

  function factsOf(session: Session): ClaudeFacts | CodexFacts {
    const { host, life, changedAt } = session;
    if (host === "codex") return alive(session) ? { runtime: "codex", turn: "running" } : { runtime: "codex", turn: "finished", shutdown: "verified" };
    const process = life === "idle" ? "idle" : alive(session) ? "live" : "gone";
    return { runtime: "claude", job: life === "settled" ? "settled" : life === "idle" ? "asking" : "open", process, justSent: life !== "settled" && momentsAgo(isoTime(changedAt), new Date(world.now())) };
  }

  return {
    sessions, alive, hostFor, arrive,
    tookPhase(session: Session, takeover: NonNullable<Session["halfWay"]>) {
      const losing = takeover.from.session && find(takeover.from.session);
      if (losing) {
        losing.title = "a talk about what it lost";
        delete losing.claimedIn;
      }
      session.title = takeover.by.title;
      session.halfWay = takeover;
    },
    cloudHost: (self: Process) => cloudFor(self, sessions, world),
    onItsWay: () => onItsWay,
    // Against everything we count on.
    arriveAfter(ms: number) { arrivesWithin = ms; },
    restart() {
      onItsWay = [];
      for (const session of sessions) if (alive(session) && session.host !== "claude-cloud") session.life = "died";
    },
    // Whatever has been on its way for long arrives, whether anybody waits for it or not.
    arriveOverdue() {
      for (const which of onItsWay) if (world.now() - which.acceptedAt >= arrivesWithin) arrive(which, which.acceptedAt + arrivesWithin);
    },
  };
}
export type FakeHosts = ReturnType<typeof fakeHosts>;

function unreadable(id: string, runtime: RuntimeId): HostReading {
  const unread = "its host didn't answer";
  return { id, facts: runtime === "codex" ? { runtime, turn: { unread } } : { runtime, job: { unread }, process: { unread }, justSent: false } };
}
