import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import type { Hub } from "../../hub/open";
import { change } from "../../hub/change";
import { planning } from "../../plan/intents";
import type { PhaseDoc } from "../../plan/docs/phase-doc";
import { phaseDocPath } from "../../plan/kinds";
import { applySteps, bindSteps } from "../../plan/revision/steps";
import { completePlan, readWritablePlan } from "../../plan/state-source";
import { RELEASE_LAYOUT } from "../../record/layout";
import { sessionOfPath } from "../../record/git-history";
import type { SavedChange, UnsentChange } from "../../record/unsent";
import type { RecordView } from "../../record/view";
import { displacedChanges } from "../../record/displaced";
import { withUnsent } from "../../record/with-unsent";
import { eventsAfter } from "../../hub/events";
import { legacyClaudeRef } from "../../sessions/own";
import { docOf } from "../fake-record";
import { valueOf } from "../hub-fixture";
import { joinedDocs, phaseDoc, task } from "../record-factories";
import type { PersonsComputer } from "./persons-computer";
import { PHASES, SPECS, TASKS } from "./shared-origin";
import { twoPeople, type Session } from "./two-people";

// Two people who revise, tick, add and rename in the same two specs. Every task has words of its own that no change takes
// away, so it can be found wherever it went.

export const REVISIONS = ["moves a task to the other spec", "moves a task and adds a phase", "retires a phase", "renames", "adds a task", "all of it"] as const;
type Revision = (typeof REVISIONS)[number];
interface At { spec: (typeof SPECS)[number]; phase: (typeof PHASES)[number] }

const BOARD: Record<string, unknown> = Object.assign({}, ...SPECS.map((spec) => joinedDocs(spec,
  PHASES.map((id) => phaseDoc({ id, title: `Phase ${id}`, file: `phases/phase-${id}.md`, tasks: TASKS.map((n) => task({ id: `${id}.${n}`, text: `${spec} ${id}.${n}` })) })), { layout: RELEASE_LAYOUT })));
const FIRST_WORDS = SPECS.flatMap((spec) => PHASES.flatMap((phase) => TASKS.map((n) => `${spec} ${phase}.${n}`)));

// `adds`: words of new tasks. `ticks`: those of a finished one. `phase`: the new one, where it has to be. `title`: what it calls which phase, and what its author saw.
interface Made { marker: string; by: PersonsComputer; session: string; n: number; adds: string[]; ticks?: string; phase?: { spec: string; id: string; title: string }; title?: Titled }
interface Titled { path: string; to: string; seen: string }
interface Preview { made: Omit<Made, "marker" | "by" | "session">; shown: Record<string, unknown>; also: string[]; request: string }
interface Told { to: string; path: string; was: string }

const phasesOf = (view: Pick<RecordView, "doc" | "paths">) => view.paths().filter((path) => path.includes("/phases/")).map((path) => ({ path, spec: path.split("/")[1]!, phase: view.doc(path) as PhaseDoc }));

export function planChanges(hubs: readonly [Hub, Hub], folder: string, project: string) {
  const world = twoPeople(hubs, folder, project, BOARD), { origin, computers } = world;
  const made: Made[] = [], previews: Preview[] = [], forgot = new Set<PersonsComputer>();
  let changes = 0;
  // `fits`: called for each waiting change that still has a place. The next push tells about the others.
  const visible = (computer: PersonsComputer, fits?: (change: UnsentChange) => void) => { const { confirmed, unsent } = world.hereOf(computer); return withUnsent(confirmed, unsent, planning.planners, planning.validate, fits); };

  function draftOf(what: Revision, { spec, phase }: At, view: RecordView, n: number): { draft: object[]; adds: string[]; title?: Titled } {
    const other = spec === "alpha" ? "beta" : "alpha", open = (view.doc(phaseDocPath(spec, phase)) as PhaseDoc).tasks.filter(({ done }) => !done).map(({ id }) => id);
    const hasOpen = (id: string) => (view.doc(phaseDocPath(spec, id)) as PhaseDoc).tasks.some(({ done }) => !done);
    const path = phaseDocPath(spec, phase), rename = { setPhase: { phase, fields: { title: `Title ${n}` } } }, title = { path, to: `Title ${n}`, seen: (view.doc(path) as PhaseDoc).title };
    const across = { moveTasks: { fromPhase: phase, toSpec: other, toPhase: "1", tasks: open.slice(0, 1) } };
    const more = { changeTask: { phase, action: "add", texts: [`more ${n}`] } };
    const newPhase = [{ addPhase: { title: `New ${n}`, tasks: [`change ${n}`], edges: { work: "setup" } } }], adds = [`change ${n}`];
    const split = (id: string) => ({ moveTasks: { fromPhase: phase, toPhase: id, tasks: open.slice(-1) } }), next = String(phasesOf(view).filter((each) => each.spec === spec).length + 1);
    switch (what) {
      case "moves a task to the other spec": return { draft: [across], adds: [] };
      case "moves a task and adds a phase": return { draft: [...newPhase, split(next)], adds };
      case "retires a phase": return { draft: [...hasOpen("2") ? [{ moveRemainingTasks: { fromPhase: "2", toPhase: "1" } }] : [], { retirePhase: { phase: "2", replacedBy: "1", reason: "One phase" } }], adds: [] };
      case "adds a task": return { draft: [more], adds: [`more ${n}`] };
      case "renames": return { draft: [rename], adds: [], title };
      case "all of it": return { draft: [across, ...newPhase, ...open.length > 1 ? [split(next)] : [], rename, more], adds: [...adds, `more ${n}`], title };
    }
  }

  // A session's document says in seconds when it wrote last. Two changes in one second would look like one writer less.
  const aSecondLater = () => world.pass(1_000);

  function keep(who: Session, change: SavedChange, rest: Omit<Made, "marker" | "by" | "session" | "n">) {
    aSecondLater();
    const by = computers[who.on], actor = { ref: legacyClaudeRef(who.id), host: hostname() }, outcome = by.save({ ...change, actor, facts: { ...actor, who: by.person, tree: by.person } });
    if (outcome.kind === "saved") made.push({ marker: world.hereOf(by).unsent.find(({ id }) => id === outcome.id)!.marker, by, session: who.id, n: changes, ...rest });
  }

  return {
    ...world, made, previews, visible,
    // As the preview makes it, without the parts that need Git.
    looksAt(who: Session, what: Revision, at: At) {
      const view = visible(computers[who.on]), { confirmed } = world.hereOf(computers[who.on]), other = at.spec === "alpha" ? "beta" : "alpha", also = what === "moves a task to the other spec" || what === "all of it" ? [other] : [];
      const n = ++changes, before = new Map([at.spec, ...also].map((name) => { const plan = readWritablePlan(view, name); if (!plan || !completePlan(plan, name)) throw Error(name); return [name, plan] as const; }));
      const { draft, adds, title } = draftOf(what, at, view, n);
      try {
        const steps = bindSteps(before, at.spec, draft), { next } = applySteps(before, at.spec, steps), [placed] = steps.flatMap(({ phases = [] }) => phases);
        const affected = [...before].flatMap(([spec, plan]) => plan.phases.flatMap((phase) => isDeepStrictEqual(next.get(spec)!.phases.find(({ id }) => id === phase.id), phase) ? [] : [{ spec, phase: phase.id, before: phase }]));
        if (confirmed.tip.kind !== "at") return;
        previews.push({ also, request: `revision-${n}`, shown: { spec: at.spec, draft: {}, steps, filePlans: [], base: confirmed.tip.sha, affected },
          made: { n, adds, ...(title && { title }), ...(placed && { phase: { spec: at.spec, id: placed.id, title: `New ${n}` } }) } });
      } catch (error) {
        // Nothing of the kind is left to do there, and the preview says so.
        if (!(error instanceof Error) || !/Expected an active phase|Invalid transfer|Task missing|Retirement needs|No remaining|no Phase /.test(error.message)) throw error;
      }
    },
    // `back`: 0 is the newest preview. Also a second time, by somebody else or after it landed.
    async applies(who: Session, back = 0) {
      const preview = previews.at(-1 - back), by = computers[who.on];
      if (!preview) return;
      aSecondLater();
      const answer = await by.revise(who.id, preview.shown, preview.also, preview.request);
      if (answer.line.startsWith("plan: saved.")) made.push({ ...preview.made, marker: preview.request, by, session: who.id });
      return answer.line;
    },
    ticks(who: Session, { spec, phase }: At, n: string) {
      const id = `${phase}.${n}`, on = (visible(computers[who.on]).doc(phaseDocPath(spec, phase)) as PhaseDoc).tasks.find((each) => each.id === id), sha = (++changes).toString(16).padStart(40, "c");
      const actor = { ref: legacyClaudeRef(who.id), host: hostname() };
      if (on && !on.done) keep(who, { command: "tick", args: { spec, phase, task: id, text: on.text, evidence: `${sha} on origin/feat/${spec}`, at: new Date(world.now()).toISOString(), session: who.id, actor, tree: computers[who.on].person, unpushed: true } }, { adds: [], ticks: on.text });
    },
    adds(who: Session, { spec, phase }: At) { keep(who, { command: "task", args: { spec, phase, action: "add", texts: [`change ${++changes}`] } }, { adds: [`change ${changes}`] }); },
    renames(who: Session, { spec, phase }: At) {
      const path = phaseDocPath(spec, phase), to = `Title ${++changes}`;
      keep(who, { command: "setWork", args: { spec, phase, fields: { title: to } } }, { adds: [], title: { path, to, seen: (visible(computers[who.on]).doc(path) as PhaseDoc).title } });
    },
    // What its author says about a phase they added. It must never reach one of somebody else.
    describes(who: Session) {
      const own = made.findLast((each) => each.session === who.id && each.phase)?.phase, here = own && phasesOf(visible(computers[who.on])).some(({ phase }) => phase.title === own.title);
      if (here) keep(who, { command: "setWork", args: { spec: own.spec, phase: own.id, fields: { outcome: `about ${own.title} (${++changes})` } } }, { adds: [] });
    },
    displaced: () => computers.flatMap(({ hub }) => valueOf(displacedChanges(hub, project))),
    forgets(who: Session) { forgot.add(computers[who.on]); computers[who.on].forgetBoard(); },
    follow() {
      for (const { id, on } of [{ id: "a", on: 0 }, { id: "b", on: 0 }, { id: "c", on: 1 }] as const)
        valueOf(change(computers[on].hub, (db) => (db.run("INSERT OR REPLACE INTO listeners (id, project, spec, seen_at) VALUES (?, ?, 'alpha', ?)", [id, project, world.now()]), { ok: true, value: undefined, events: "bookkeeping" })));
    },

    // After every step.
    wrongNow(): string[] {
      const markers = origin.markers(), there = { doc: (path: string) => docOf(origin.record, path), paths: () => [...origin.record.filesAt(origin.record.tip).keys()] };
      return [
        ...markers.filter((marker, at) => markers.indexOf(marker) !== at).map((marker) => `${marker} landed twice`),
        ...wrongIn("origin", there, ({ marker }) => markers.includes(marker)),
        ...computers.flatMap((computer) => {
          const { confirmed, unsent } = world.hereOf(computer);
          if (confirmed.tip.kind !== "at") return [];
          const own = made.filter(({ by }) => by === computer), lost = droppedOn(computer), waits = (marker: string) => unsent.some((each) => each.marker === marker), fitting = new Set<string>();
          const shown = visible(computer, ({ marker }) => fitting.add(marker));
          return [...wrongIn(computer.person, shown, ({ marker, by }) => by !== computer || (waits(marker) && !fitting.has(marker) && !markers.includes(marker)) ? undefined : waits(marker) || markers.includes(marker)),
            ...own.filter(({ marker, session }) => !markers.includes(marker) && !waits(marker) && !lost.includes(session)).map(({ n }) => `change ${n} is gone and nobody was told`)];
        }),
      ];
    },
    // Once everything has come to rest.
    wrongAtTheEnd(): string[] {
      const markers = origin.markers();
      return [
        ...computers.flatMap((computer) => {
          const own = [...new Map(made.filter(({ by, marker }) => by === computer && markers.includes(marker)).map((each) => [each.marker, each])).values()], { unsent, confirmed } = world.hereOf(computer);
          // One that two computers saved is the first one's.
          const alone = own.filter(({ marker }) => !made.some((each) => each.marker === marker && each.by !== computer)), order = alone.map(({ marker }) => markers.indexOf(marker));
          return [...unsent.map(({ command, problem }) => `${computer.person}'s ${command} never leaves: ${problem}`), ...order.some((at, n) => n > 0 && at < order[n - 1]!) ? [`${computer.person}'s changes landed in another order`] : [],
            ...confirmed.paths().some((path) => !isDeepStrictEqual(confirmed.doc(path), docOf(origin.record, path))) ? [`${computer.person} doesn't see the board as it is`] : []];
        }),
        ...finishedAndMoved(), ...wrongNews(),
      ];
    },
    clashes: () => clashes().length,
    // How often a session was told that a change replaced another.
    heard: (session: string) => computers.flatMap(eventsOn).filter(({ kind, toSession }) => kind === "change-replaced" && toSession === session).length,
  };

  // `has`: whether the change is in it. Undefined: nobody has to know.
  function wrongIn(where: string, view: Pick<RecordView, "doc" | "paths">, has: (each: Made) => boolean | undefined): string[] {
    const phases = phasesOf(view), tasks = phases.flatMap(({ phase }) => phase.tasks), times = (words: string) => tasks.filter(({ text }) => text === words).length;
    const all = [...new Map(made.map((each) => [each.marker, each])).values()];
    return [
      ...phases.flatMap(({ spec, phase: { id, title, outcome } }) => { const about = /^about (New \d+) /.exec(outcome)?.[1]; return about && about !== title ? [`${where} says of ${spec} ${id} what was meant for ${about}`] : []; }),
      ...FIRST_WORDS.filter((words) => times(words) !== 1).map((words) => `${where} has "${words}" ${times(words)} times`),
      ...all.flatMap((each) => {
        const { adds, ticks, phase, n } = each, is = made.filter(({ marker }) => marker === each.marker).map(has).find((known) => known !== undefined);
        const wrong = (what: string, count: number) => count > 1 || (is !== undefined && count !== Number(is)) ? [`${where} has ${what} of change ${n} ${count} times`] : [];
        const at = phase && phases.filter((one) => one.phase.title === phase.title);
        return [...adds.flatMap((words) => wrong(`"${words}"`, times(words))), ...ticks !== undefined && is && !tasks.some(({ text, done }) => text === ticks && done) ? [`${where} has the tick of change ${n} undone`] : [],
          ...at ? [...wrong("the new phase", at.length), ...at.filter(({ spec, phase: { id } }) => spec !== phase.spec || id !== phase.id).map(({ phase: { id } }) => `${where} has the new phase of change ${n} as ${id}`)] : []];
      }),
    ];
  }

  function versions(): string[] {
    const chain: string[] = [];
    for (let at = origin.record.tip; at !== undefined; at = origin.record.commits.get(at)!.parent) chain.unshift(at);
    return chain;
  }

  // A finished task is the record of its phase's work.
  function finishedAndMoved(): string[] {
    const homes = new Map<string, string>(), moved = new Set<string>();
    for (const sha of versions()) for (const [path, text] of origin.record.filesAt(sha)) if (path.includes("/phases/"))
      for (const { text: words, done } of (JSON.parse(text) as PhaseDoc).tasks) if (done) {
        if ((homes.get(words) ?? path) !== path) moved.add(words);
        homes.set(words, path);
      }
    return [...moved].map((words) => `"${words}" was finished and moved afterwards`);
  }

  function eventsOn({ hub }: PersonsComputer) {
    return valueOf(eventsAfter(hub, { hub: hub.id, seq: world.newsBefore.get(hub)! })).events.filter((event) => event.project === project);
  }
  function droppedOn(computer: PersonsComputer) { return eventsOn(computer).flatMap(({ kind, toSession }) => kind === "change-dropped" && toSession ? [toSession] : []); }

  // Read from origin's commits by hand: a title that took the place of one that its author hadn't seen.
  function clashes(): { told: Told[]; marker: string }[] {
    const { commits } = origin.record;
    const authors = new Map<string, string | undefined>(), found: { told: Told[]; marker: string }[] = [];
    for (const sha of versions()) {
      const { parent, message, files } = commits.get(sha)!, marker = /^Spec-Change: (\S+)$/m.exec(message)?.[1], before = origin.record.filesAt(parent);
      const session = [...files.keys()].filter((path) => files.get(path) !== before.get(path)).flatMap(sessionOfPath)[0];
      const each = made.find((one) => one.marker === marker && one.session === session), title = each?.title;
      if (!title) continue;
      const was = (JSON.parse(before.get(title.path)!) as PhaseDoc).title, theirs = authors.get(title.path);
      // Without an author it is as old as the board, and who made the change had seen something newer that was not sent yet.
      if (was !== title.seen && was !== title.to && theirs !== undefined && theirs !== session) found.push({ marker: marker!, told: [session, theirs].flatMap((to) => to === undefined ? [] : [{ to, path: title.path, was }]) });
      authors.set(title.path, session);
    }
    return found;
  }

  function wrongNews(): string[] {
    const expected = clashes().flatMap(({ told }) => told);
    return computers.flatMap((computer) => {
      const here = computer.person === "taras" ? ["c"] : ["a", "b"], key = ({ to, path, was }: Told) => `${to} ${path} ${was}`;
      const heard = eventsOn(computer).flatMap(({ kind, text, toSession: to = "", spec = "" }) => {
        const [, phase = "", was = ""] = /to the title in phase (\w+) of .* was: "(.*)"$/.exec(text) ?? [];
        return kind === "change-replaced" && phase ? [key({ to, path: phaseDocPath(spec, phase), was })] : [];
      }).sort();
      const should = expected.filter(({ to }) => here.includes(to)).map(key).sort();
      // Whoever reads everything again hears only of its own.
      const isRight = forgot.has(computer) ? heard.every((each) => should.includes(each)) : isDeepStrictEqual(heard, should);
      return isRight ? [] : [`${computer.person}'s sessions heard [${heard}], and it was [${should}]`];
    });
  }
}
export type PlanChanges = ReturnType<typeof planChanges>;
