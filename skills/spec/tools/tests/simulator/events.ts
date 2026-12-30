import * as fc from "fast-check";
import { enter, givesBack } from "../../crew/rules/entering";
import { openTab } from "../../crew/rules/slots";
import { handOff, pause, resumeCrew, takeOver } from "../../crew/rules/takeover";
import { idle } from "./checks";
import type { Computer } from "./computer";
import { names, type Session } from "./fake-hosts";
import { breaksOff, type Does } from "./outside-changes";
import { folderOf, PROJECT, titleOf } from "./plan";
import type { Luck } from "./processes";

// One thing that happens. `which` picks among whatever is there at that moment.
export type Event =
  | { what: "tick" | "whole tick" | "wake" | "pause" | "resume" | "hand off" | "take over" | "answer" | "own session" | "open tab" | "take away"; crew: string }
  | { what: "go on"; which: number; luck: Luck }
  | { what: "session"; which: number; does: Does | "claims" | "dies" | "leaves edits" | "gives back" }
  | { what: "by hand" | "crash"; which: number }
  | { what: "wait"; seconds: number }
  | { what: "restart" | "origin goes" | "origin is back" };

const which = fc.nat(11);
const crew = fc.constantFrom("crew-alpha", "crew-beta");
const of = <const What extends Event["what"]>(...what: What[]) => fc.constantFrom(...what);

// How often each kind of thing happens, for whoever adds some of their own.
export const kinds = [
  { weight: 30, arbitrary: fc.record({ what: of("go on"), which, luck: fc.constantFrom<Luck>("good", "good", "good", "good", "good", "good", "answer lost", "refused", "dies", "dies") }) },
  { weight: 10, arbitrary: fc.record({ what: of("tick", "whole tick", "whole tick"), crew }) },
  { weight: 12, arbitrary: fc.record({ what: of("session"), which, does: fc.constantFrom("claims", "finishes", "finishes", "asks", "dies", "leaves edits", "gives back") }) },
  { weight: 5, arbitrary: fc.record({ what: of("wait"), seconds: fc.constantFrom(20, 130, 130, 4000) }) },
  { weight: 4, arbitrary: fc.record({ what: of("wake"), crew }) },
  { weight: 6, arbitrary: fc.record({ what: of("pause", "resume", "resume", "hand off", "take over", "take over", "answer", "own session", "own session", "open tab", "take away", "take away"), crew }) },
  { weight: 3, arbitrary: fc.record({ what: of("by hand", "crash"), which }) },
  { weight: 1, arbitrary: fc.record({ what: of("restart", "origin goes", "origin is back") }) },
] satisfies fc.WeightedArbitrary<Event>[];

export const events: fc.Arbitrary<Event[]> = fc.array(fc.oneof(...kinds), { minLength: 1, maxLength: 70, size: "max" });

export const pick = <T>(from: readonly T[], which: number): T | undefined => from[which % Math.max(1, from.length)];

export async function apply(computer: Computer, event: Event): Promise<void> {
  const { store, jobs, hosts, origin, plan, reached } = computer;
  switch (event.what) {
    case "tick":
      if (jobs.waiting().length < 4) await computer.tick(event.crew);
      return;
    case "whole tick": {
      const tick = await computer.tick(event.crew);
      await jobs.finish(tick.id);
      computer.violations.push(...idle(computer, event.crew));
      return;
    }
    case "go on": {
      const job = pick(jobs.waiting(), event.which);
      if (!job) return;
      if (event.luck === "dies" && job.call === "change the rows") reached.add("a phase was taken over by a process that died half way");
      if (event.luck === "dies" && !/^(start|wake|send in) /.test(job.call)) return jobs.kill(job.id);
      return jobs.advance(job.id, event.luck);
    }
    case "crash": return jobs.kill(pick(jobs.waiting(), event.which)?.id ?? "");
    case "wake": {
      const known = store.read().workers.filter((worker) => worker.run === event.crew);
      const worker = known.findLast(({ state }) => state === "ended") ?? known.findLast(({ state, host }) => state === "started" && host === "codex");
      if (worker) await computer.message(event.crew, worker.id, worker.state === "ended");
      return;
    }
    case "pause": return void computer.editRun(event.crew, pause);
    case "resume": return void computer.editRun(event.crew, (run) => resumeCrew(run, run.overseer ?? ""));
    case "hand off": return void computer.editRun(event.crew, (run) => handOff(run, run.overseer ?? ""));
    case "take over": {
      if (jobs.waiting().some(({ by, call }) => by === store.read().runs.find(({ id }) => id === event.crew)?.overseer && /^(start|answer)/.test(call))) reached.add("a crew was taken over in the middle of a start");
      return void computer.editRun(event.crew, (run) => takeOver(run, { by: `${run.overseer ?? "o"}'`, asked: true, overseer: { kind: "running" } }));
    }
    case "answer": {
      const question = computer.cloud.questions.open().find(({ spec }) => event.crew.endsWith(spec));
      if (question) return computer.cloud.questions.answer(question);
      const asked = plan.find(({ spec, asked }) => asked && event.crew.endsWith(spec));
      if (asked) asked.asked = false;
      return;
    }
    case "own session": return ownSession(computer, event.crew);
    case "open tab": return tabOpens(computer, event.crew);
    case "take away": return takeAway(computer, event.crew);
    case "session": {
      const session = pick(hosts.sessions.filter(hosts.alive), event.which);
      if (session) act(computer, session, event.does);
      return;
    }
    case "by hand": {
      const session = pick(hosts.sessions.filter((each) => !hosts.alive(each) && each.host !== "claude-cloud"), event.which);
      if (session) Object.assign(session, { life: "working", changedAt: computer.now(), byHand: true, resumed: true, lookedBefore: jobs.waiting().map(({ id }) => id), turns: session.turns + 1 });
      return;
    }
    case "wait": return computer.pass(event.seconds * 1000);
    case "restart":
      for (const { id } of jobs.waiting()) jobs.kill(id);
      return hosts.restart();
    case "origin goes": origin.offline = true; return;
    case "origin is back": origin.offline = false; return;
  }
}

export function act(computer: Computer, session: Session, does: Extract<Event, { what: "session" }>["does"]): void {
  // It can only push.
  if (session.host === "claude-cloud") return breaksOff(does) ? undefined : computer.cloud.act(session, does);
  const { store, outside } = computer;
  const phase = computer.workOf(session);
  const settle = (life: Session["life"]) => { Object.assign(session, { life, changedAt: computer.now() }); delete session.byHand; };
  if (does === "dies" || does === "leaves edits") {
    if (phase && does === "leaves edits" && computer.takeClaim(session)) {
      const row = store.read().workers.find((worker) => worker.state === "started" && names(worker.session, session.id));
      Object.assign(phase, { edits: 3, editedBy: { session: session.id, cwd: session.cwd, inPersonsTab: row !== undefined && row.run === undefined } });
    }
    return settle("died");
  }
  // Nobody here can know yet what a session does that a person just resumed. It may die, it finishes nothing.
  if (session.byHand) return;
  const holds = computer.takeClaim(session);
  if (does === "claims" || (phase && !holds)) return;
  if (does === "gives back") {
    if (phase) phase.edits = 0;
    if (session.id.startsWith("tab")) return giveBack(computer, session.id);
    // A crew's worker hands off half way. Claude keeps its session open.
    if (!phase) return;
    computer.giveClaimBack(session);
    return settle(session.host === "claude" ? "idle" : "settled");
  }
  if (breaksOff(does) || (phase && outside.has(phase))) {
    if (!phase || !outside.has(phase) || outside.work(session, phase, does) === "goes on") return;
    phase.edits = 0;
    computer.giveClaimBack(session);
    return settle("settled");
  }
  if (phase && does === "finishes") Object.assign(phase, { done: true, edits: 0 });
  if (phase && does === "asks") Object.assign(phase, { asked: !phase.done, edits: 0 });
  if (/ babysit /.test(session.title) && does === "finishes") store.change((crews) => ({ ok: true, value: { ...crews, runs: crews.runs.map((run) => session.title.startsWith(run.spec ?? "-") ? { ...run, state: "finished" } : run) } }));
  computer.giveClaimBack(session);
  settle("settled");
}

const freePhase = ({ plan }: Computer, crew: string) => plan.find((phase) => crew.endsWith(phase.spec) && !phase.done && phase.needs.length === 0);

// A person has a tab opened for a phase. Whether a session ever takes it there is another matter.
function tabOpens(computer: Computer, crew: string): void {
  const phase = freePhase(computer, crew);
  if (!phase) return;
  const work = { kind: "execute", spec: phase.spec, target: phase.id } as const;
  const id = `promise${computer.store.read().workers.length + 1}`;
  computer.take((crews) => openTab(crews, { id, project: PROJECT, host: "claude", title: titleOf(phase), cwd: folderOf(computer.plan, work), ...work }, computer.now()));
}

// A person opens a session in a folder of its own, for a phase that somebody of this crew works on.
async function takeAway({ store, hosts, jobs, plan, now, takeAway: start }: Computer, crew: string): Promise<void> {
  const worker = store.read().workers.find(({ run, kind, state, session }) => run === crew && kind === "execute" && state === "started" && hosts.sessions.some((each) => !each.byHand && hosts.alive(each) && names(session, each.id)));
  const phase = worker && plan.find(({ spec, id }) => spec === worker.spec && id === worker.target);
  if (!phase || jobs.waiting().length >= 4) return;
  const id = `own${hosts.sessions.length + 1}`;
  const session: Session = { id, host: "claude", title: "a talk", cwd: `/own/${id}`, life: "working", told: [], turns: 1, createdAt: now(), changedAt: now() };
  hosts.sessions.push(session);
  await start(session, phase);
}

// A person opens a session and takes a phase in it.
function ownSession(computer: Computer, crew: string): void {
  const { plan, hosts } = computer;
  const free = freePhase(computer, crew);
  if (!free) return;
  const title = titleOf(free), id = `tab${hosts.sessions.length + 1}`;
  const work = { kind: "execute", spec: free.spec, target: free.id } as const;
  const cwd = folderOf(plan, work);
  const taken = computer.take((crews) => enter(crews, { id, project: PROJECT, host: "claude", title, session: id, cwd, ...work }, computer.now()));
  if (taken.kind !== "admitted") return;
  hosts.sessions.push({ id, host: "claude", title, cwd, life: "working", told: [], turns: 1, createdAt: computer.now(), changedAt: computer.now() });
}

function giveBack({ store, hosts, now, giveClaimBack }: Computer, id: string): void {
  const session = hosts.sessions.find((each) => each.id === id)!;
  giveClaimBack(session);
  store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((worker) => {
    const back = worker.session === id ? givesBack(worker, now()) : undefined;
    return back?.ok ? back.value : worker;
  }) } }));
  Object.assign(session, { title: "a talk about something else", gaveBack: true });
}
