import * as fc from "fast-check";
import { runAction } from "../../core/run-action";
import { rotate } from "../../crew/actions/rotate";
import { startedChat } from "../../crew/actions/started-chat";
import { rotationRow } from "../../crew/overseer/rotation-store";
import { isSession, type Crews, type CrewRun } from "../../crew/rules/crews";
import { marksAfter, unnoted, type Mark, type ReadChat } from "../../crew/rules/noting";
import { beginRotation, counts, openRotation, takeOverCrew } from "../../crew/rules/rotation";
import { strangerRefusal } from "../../crew/rules/takeover";
import { livenessOfStarted } from "../../crew/worker-liveness";
import type { PersonMessage } from "../../runtime/overseer-chat";
import type { Computer } from "./computer";
import { apply, kinds, pick, type Event } from "./events";
import type { Session } from "./fake-hosts";
import { ALPHA, BETA } from "./story";
import type { Process } from "./processes";

// Crews that move to fresh chats while everything else goes on: a person types, overseers note and rotate, started chats
// take over, and any process can die between two calls.

export type MovingEvent = Event | { what: "type" | "note" | "rotate" | "somebody else takes over"; crew: string } | { what: "started chat takes over"; which: number };

const crew = fc.constantFrom(ALPHA, BETA);
const own = [
  { weight: 9, arbitrary: fc.record({ what: fc.constantFrom("type" as const, "note" as const, "rotate" as const, "rotate" as const), crew }) },
  { weight: 9, arbitrary: fc.record({ what: fc.constant("started chat takes over" as const), which: fc.nat(5) }) },
  { weight: 1, arbitrary: fc.record({ what: fc.constant("somebody else takes over" as const), crew }) },
  { weight: 3, arbitrary: fc.record({ what: fc.constant("wait" as const), seconds: fc.constant(660) }) },
] satisfies fc.WeightedArbitrary<MovingEvent>[];
export const movingEvents: fc.Arbitrary<MovingEvent[]> = fc.array(fc.oneof(...kinds, ...own), { minLength: 1, maxLength: 60, size: "max" });

export const MOMENTS = ["a chat took over that nobody had an answer about", "a chat came too late", "a chat could not tell yet", "a rotation ran out of time", "a rotation ended because somebody else took over",
  "a rotation was joined", "a paused crew moved", "a message was typed in an old chat", "a note came after a takeover", "a message came while the note was written"] as const;

const titleOfNext = (spec: string | undefined, n: number) => `${spec} oversee-crew ${n}`;
export const chatsStarted = ({ hosts }: Computer, spec: string | undefined): Session[] => hosts.sessions.filter(({ title }) => title.startsWith(`${spec} oversee-crew `));

export function movingCrews(world: Computer) {
  const { store, jobs, hosts, reached } = world;
  const said = new Map<string, PersonMessage[]>(), marks = new Map<string, string>(), dealtWith = new Set<string>();
  // As the hub's triggers keep it.
  const ranBy = new Map<string, string[]>();
  let made = 0;
  const reach = (moment: (typeof MOMENTS)[number]) => reached.add(moment);
  const runOf = (id: string, crews: Crews = store.read()) => crews.runs.find((run) => run.id === id)!;
  const chatsOf = (run: string): ReadChat[] => (ranBy.get(run) ?? []).map((session) => ({ session, messages: said.get(session) ?? [], ...(marks.has(session) && { notedThrough: marks.get(session)! }) }));

  function rememberOverseers(): void {
    for (const { id, overseer } of store.read().runs) if (overseer !== undefined) ranBy.set(id, [...new Set([...ranBy.get(id) ?? [], overseer])]);
  }
  rememberOverseers();

  // A person types in any chat of the crew, also one it left long ago.
  function type(id: string): void {
    const chats = ranBy.get(id)!, session = chats[made % chats.length]!;
    if (session !== runOf(id).overseer) reach("a message was typed in an old chat");
    said.set(session, [...said.get(session) ?? [], { id: `m${++made}`, text: "keep it private", sender: "person" }]);
  }

  const note = (id: string) => jobs.start(runOf(id).overseer ?? "nobody", async (self) => {
    const named = new Set(chatsOf(id).flatMap((chat) => unnoted(chat).map((message) => message.id)));
    if (await self.outside("write the note") !== "good") return;
    const after = marksAfter(chatsOf(id), named);
    if ("skipped" in after) return void reach("a message came while the note was written");
    if (strangerRefusal(runOf(id), self.by) !== undefined) return void reach("a note came after a takeover");
    // As saveNote: only from where it was read, all or nothing.
    const isCurrent = ({ session, was }: Mark) => marks.get(session) === was;
    if (!after.marks.every(isCurrent)) return;
    for (const { session, through } of after.marks) marks.set(session, through);
    for (const message of named) dealtWith.add(message);
  });

  // `crew rotate` with one look. The next one goes on from the row.
  const rotateOnce = (id: string) => jobs.start(runOf(id).overseer ?? "nobody", async (self) => {
    const { spec } = runOf(id), before = openRotation(store.read(), runOf(id));
    if (before) {
      reach("a rotation was joined");
      return void await lookAt(self, before.id);
    }
    const wanted = { id: `x${++made}`, run: id, by: self.by, sender: self.id, overseers: ranBy.get(id)!.length, titled: (n: number) => titleOfNext(spec, n) };
    const begun = store.change((crews) => beginRotation(crews, wanted, world.now()));
    const begunRow = begun.ok ? openRotation(begun.value, runOf(id, begun.value)) : undefined;
    if (begunRow) await lookAt(self, begunRow.id);
  });

  async function lookAt(self: Process, id: string): Promise<void> {
    const host = hosts.hostFor(self, "claude"), row = rotationRow(store, id);
    await runAction(row, rotate({
      me: self.id, isGone: jobs.isGone, now: world.now, host,
      counts: (rotation) => counts(rotation, runOf(rotation.run)),
      request: async ({ title }) => ({ ok: true, value: { title, cwd: "/crm", prompt: "/spec oversee-crew" } }),
      async look({ session, title, start }) {
        const [reading] = await host.list([{ id: session, title }]);
        return { liveness: livenessOfStarted(reading!, Date.parse(start?.sentAt ?? ""), world.now()) };
      },
    }));
    const { stage, session, why } = row.read()!;
    if (stage !== "cancelled") return;
    if (why?.includes("10 minutes")) reach("a rotation ran out of time");
    // `claude stop`, when it works.
    const chat = hosts.sessions.find((each) => isSession({ session }, each.id));
    if (chat && await self.outside(`stop ${chat.title}`) === "good") Object.assign(chat, { life: "died", changedAt: world.now() });
  }

  // The new chat runs `crew start`, once or as often as it likes.
  const startedTakesOver = (chat: Session) => jobs.start(chat.id, async (self) => {
    const id = store.read().runs.find(({ spec }) => chat.title.startsWith(`${spec} `))!.id;
    const role = await startedChat(store.read(), runOf(id), { session: chat.id, host: hosts.hostFor(self, "claude"), isGone: jobs.isGone, now: world.now, maybe: ({ title }) => title === chat.title });
    if (role?.kind === "unsettled") return void reach("a chat could not tell yet");
    if (role?.kind === "late") return void reach("a chat came too late");
    const before = runOf(id).state;
    if (await self.outside("take the crew over") !== "good") return;
    const wasUnanswered = role?.rotation.session === undefined;
    const taken = store.change((crews) => takeOverCrew(crews, id, { by: chat.id, asked: false, overseer: { kind: "running" }, ...(role && { next: role.rotation.id }) }));
    if (!taken.ok || !role) return;
    if (wasUnanswered) reach("a chat took over that nobody had an answer about");
    if (before === "paused") reach("a paused crew moved");
  });

  function somebodyElse(id: string): void {
    if (openRotation(store.read(), runOf(id))) reach("a rotation ended because somebody else took over");
    store.change((crews) => takeOverCrew(crews, id, { by: `person${++made}`, asked: true, overseer: { kind: "running" } }));
  }

  // Only a person ends a pause, whatever moves meanwhile.
  const pausesLost: string[] = [];
  const pausedNow = () => store.read().runs.filter(({ state }) => state === "paused").map(({ id }) => id);

  async function happens(event: MovingEvent): Promise<void> {
    const paused = pausedNow(), isFree = jobs.waiting().length < 4;
    switch (event.what) {
      case "type": type(event.crew); break;
      case "note": if (isFree) await note(event.crew); break;
      case "rotate": if (isFree) await rotateOnce(event.crew); break;
      case "somebody else takes over": somebodyElse(event.crew); break;
      case "started chat takes over": {
        const chat = pick([...chatsStarted(world, "alpha"), ...chatsStarted(world, "beta")].filter(hosts.alive), event.which);
        if (chat && isFree) await startedTakesOver(chat);
        break;
      }
      default: await apply(world, event);
    }
    rememberOverseers();
    if (event.what !== "resume") pausesLost.push(...paused.filter((id) => runOf(id).state === "running").map((id) => `the pause of ${id} got lost`));
  }

  // Judged by trying it for every chat there is, not from the rows.
  function mayTakeOver(crews: Crews, run: CrewRun): string[] {
    const nameless = (chat: Session) => crews.rotations.find(({ title, session, start }) => title === chat.title && session === undefined && start)?.id;
    return chatsStarted(world, run.spec).filter((chat) => chat.id !== run.overseer).filter((chat) => {
      const next = nameless(chat);
      return takeOverCrew(crews, run.id, { by: chat.id, asked: false, overseer: { kind: "running" }, ...(next && { next }) }).ok;
    }).map(({ title }) => title);
  }

  function wrong(): string[] {
    const crews = store.read();
    return [...pausesLost, ...crews.runs.flatMap((run) => {
      const next = mayTakeOver(crews, run), { overseer } = run;
      const lost = chatsOf(run.id).flatMap((chat) => { const open = new Set(unnoted(chat).map(({ id }) => id)); return chat.messages.filter(({ id }) => !dealtWith.has(id) && !open.has(id)); });
      const isStuck = run.state !== "finished" && overseer !== undefined && !takeOverCrew(crews, run.id, { by: overseer, asked: false, overseer: { kind: "running" } }).ok;
      return [
        ...(next.length > 1 ? [`two chats may take ${run.id} over: ${next.join(", ")}`] : []),
        ...(run.state === "finished" && next.length ? [`${next[0]} may take over a crew that is finished`] : []),
        ...lost.map(({ id }) => `nobody ever hears ${id} of ${run.id}`),
        ...(isStuck ? [`the overseer of ${run.id} is refused its own crew`] : []),
      ];
    })];
  }

  // Everything answers now. Whatever broke before, the overseer that is left moves its crew with the ordinary command.
  async function movesOnceMore(): Promise<string[]> {
    for (const { id } of jobs.waiting()) await jobs.finish(id);
    world.pass(11 * 60_000);
    const problems: string[] = [];
    for (const { id, state, overseer } of store.read().runs) {
      if (state === "finished" || overseer === undefined) continue;
      const left = openRotation(store.read(), runOf(id));
      if (left) await jobs.finish((await rotateOnce(id)).id);
      if (openRotation(store.read(), runOf(id))) await jobs.finish((await rotateOnce(id)).id);
      await jobs.finish((await rotateOnce(id)).id);
      const chat = hosts.sessions.find((each) => isSession({ session: openRotation(store.read(), runOf(id))?.session }, each.id));
      if (chat) await jobs.finish((await startedTakesOver(chat)).id);
      if (!chat || runOf(id).overseer !== chat.id) problems.push(`${id} can't move any more`);
      if (runOf(id).state !== state) problems.push(`${id} was ${state} before it moved`);
    }
    rememberOverseers();
    return [...problems, ...wrong()];
  }

  return { happens, wrong, movesOnceMore, rotateOnce, startedTakesOver, somebodyElse, chatsOf, runOf };
}
