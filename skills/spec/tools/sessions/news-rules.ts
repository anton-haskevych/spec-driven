import { acceptsDeployment } from "../core/spec-completion";
import type { WaitsUntil } from "../core/phase-edges";
import { phasesInRef } from "../core/phase-ref";
import type { NeededWork } from "../graph/needed-work";
import { planChanges, type PlanChange } from "../plan/plan-diff";
import { sameHost } from "./same-host";

// What concerns a session, decided from what it last heard and what the remote has confirmed since. Where a change happened
// says what is told. Who made it only gives the names.

export interface Listener { spec: string; phase?: string }

export interface Heard {
  specs: Record<string, SpecHeard>;
  // The session that holds its phase.
  holder?: string;
  holderMachine?: string;
}

export interface SpecHeard {
  status?: string;
  stale?: string;
  phases: Record<string, PhaseHeard>;
}

export interface PhaseHeard {
  pr?: string;
  needs: string[];
  // A digest of each task's words and of each answer.
  tasks: Record<string, string>;
  answers: Record<string, string>;
  progress: Progress;
  // Work outside the repository. It is never "on main".
  isTask?: true;
}

// How far a phase is. Each step includes the ones before it.
export type Progress = "open" | "finished" | "on main" | "deployed";

export interface Now {
  heard: Heard;
  waitsFor: readonly NeededWork[];
  // `at`: "at 09:10", with its day when that isn't today.
  holder?: { session: string; machine: string; person: string; at: string };
  // The words behind a digest.
  words(spec: string, id: string): { text: string; by?: string } | undefined;
}

// Who changed something since the session last heard. Undefined: nobody can tell any more.
export interface Authors { others: readonly string[]; self: boolean }
export type Who = (spec: string, phase?: string) => Authors | undefined;

export interface Comparison { self: string; host: string; listener: Listener; heard: Heard; now: Now; who: Who }

const STEPS: readonly Progress[] = ["open", "finished", "on main", "deployed"];
const ENOUGH: Record<WaitsUntil, Progress> = { completed: "finished", merged: "on main", deployed: "deployed" };
const ENDED = new Set(["done", "good-enough", "abandoned"]);
const MOST_CHANGES = 5;
const MOST_WORDS = 160;

export function newsFor(compared: Comparison): string[] {
  const { listener: { spec, phase }, heard, now } = compared, was = heard.specs[spec], is = now.heard.specs[spec];
  // A spec that just came to the board is no change of its plan.
  if (!was || !is) return holderNews(compared);
  const arrived = arrivals(compared);
  return [
    ...holderNews(compared),
    ...statusNews(compared, was, is),
    ...planNews(compared, was, is),
    ...answerNews(compared, was, is),
    ...arrivedLines(arrived),
    ...neededPlanNews(compared),
    // Whoever has no phase of its own follows all of them.
    ...phase === undefined ? progressNews(compared, was, is, new Set(arrived.flatMap((each) => each.spec === spec && each.phase !== undefined ? [each.phase] : []))) : [],
  ];
}

// The session made the change itself, or a helper of it did.
function isOwn({ who }: Comparison, spec: string, phase?: string): boolean {
  const authors = who(spec, phase);
  return !!authors?.self && !authors.others.length;
}

// The other claim can have come and gone while this computer slept. Then the board says who went on.
function holderNews({ self, host, listener: { spec, phase }, heard, now, who }: Comparison): string[] {
  const { holder } = now;
  if (phase === undefined || (!holder && !heard.holder)) return [];
  if (holder && holder.session === self && sameHost(holder.machine, host)) return [];
  if (holder && holder.session === heard.holder && heard.holderMachine && sameHost(holder.machine, heard.holderMachine)) return [];
  if (holder) return [`${holder.person} took phase ${phase} of ${spec} ${holder.at}. The phase is theirs now. What is in your folder stays there.`];
  const others = who(spec, phase)?.others ?? [], is = now.heard.specs[spec]?.phases[phase];
  const went = others.length ? ` ${listed(others)} worked on it meanwhile${is ? `, and it is ${is.progress === "open" ? "not finished" : howFar(is)}` : ""}.` : "";
  return [`Nobody holds phase ${phase} of ${spec} any more.${went} What is in your folder stays there. Take it again before you go on with it.`];
}

function statusNews(compared: Comparison, was: SpecHeard, is: SpecHeard): string[] {
  const { listener: { spec }, who } = compared;
  if (isOwn(compared, spec)) return [];
  const names = namesOf([who(spec)]);
  return [
    ...is.status !== was.status && is.status !== undefined ? [`${spec} has the status "${is.status}" now${names && ` (${names})`}.`] : [],
    ...is.stale !== was.stale && is.stale !== undefined ? [`${spec} is marked as out of date${names && ` by ${names}`}: "${short(is.stale)}"`] : [],
  ];
}

// Its own phase in detail. Of the others only which ones, so that parallel workers don't hear each other's every step.
function planNews(compared: Comparison, was: SpecHeard, is: SpecHeard): string[] {
  const { listener: { spec, phase } } = compared;
  const changes = planChanges(shapesOf(was), shapesOf(is)).filter(({ phases }) => !phases.every((each) => isOwn(compared, spec, each)));
  const [detailed, elsewhere] = [changes.filter(({ phases }) => phase === undefined || phases.includes(phase)), changes.filter(({ phases }) => phase !== undefined && !phases.includes(phase))];
  return [
    ...detailed.length ? [changedLine(compared, spec, detailed)] : [],
    ...elsewhere.length ? [`Other phases of ${spec} changed too: ${listed([...new Set(elsewhere.flatMap(({ phases }) => phases))])}.`] : [],
  ];
}

function changedLine({ now: { words }, who }: Comparison, spec: string, changes: readonly PlanChange[]): string {
  const phases = [...new Set(changes.flatMap((change) => change.phases))];
  const names = namesOf(phases.map((phase) => who(spec, phase))), one = phases.length === 1;
  const shown = changes.slice(0, MOST_CHANGES).map(({ text, worded = [] }) => {
    const said = worded.length === 1 ? words(spec, worded[0]!) : undefined;
    return said ? `${text}, "${short(said.text)}"` : text;
  });
  const said = [...shown, ...changes.length > MOST_CHANGES ? [`${changes.length - MOST_CHANGES} more`] : []].join(" · ");
  const [what, What] = one ? [`phase ${phases[0]} of ${spec}`, `Phase ${phases[0]} of ${spec}`] : [`the plan of ${spec}`, `The plan of ${spec}`];
  return `${names ? `${names} changed ${what}` : `${What} changed`}: ${said}.`;
}

function answerNews(compared: Comparison, was: SpecHeard, is: SpecHeard): string[] {
  const { listener: { spec, phase }, now: { words } } = compared;
  if (isOwn(compared, spec)) return [];
  return Object.entries(is.phases).filter(([id]) => phase === undefined || id === phase).flatMap(([id, { answers }]) => Object.keys(answers).flatMap((question) => {
    const said = answers[question] === was.phases[id]?.answers[question] ? undefined : words(spec, question);
    return said ? [`${said.by ?? "Somebody"} answered ${question} on phase ${id} of ${spec}: "${short(said.text)}"`] : [];
  }));
}

interface Arrival { spec: string; phase?: string; how: string; for: string }

// What moved of the work it waits for, in other specs and in its own. A need it didn't know yet counts as open before, so
// one that is new and there already is told too.
function arrivals(compared: Comparison): Arrival[] {
  const { heard, now } = compared;
  return needsOf(compared).flatMap(({ need, name }): Arrival[] => {
    const { spec, phases, until } = need, was = heard.specs[spec], is = now.heard.specs[spec];
    if (!is) return [];
    const report = (progress: Progress, closed = false) => {
      const enough = (until === "completed" && closed) || (isAtLeast(progress, ENOUGH[until])
        && (until !== "deployed" || acceptsDeployment(is.status)));
      return enough ? `${name} waited for it.` : `${name} waits until it is ${ENOUGH[until]}.`;
    };
    if (phases === undefined) {
      const [before, after] = [wholeOf(was), wholeOf(is)];
      return before.how === after.how ? [] : [{ spec, how: after.how, for: report(after.progress, after.isEnded) }];
    }
    const moved = phasesInRef(phases, Object.keys(is.phases)).filter((id) => is.phases[id]!.progress !== (was?.phases[id]?.progress ?? "open") && !isOwn(compared, spec, id));
    return moved.map((id) => {
      const { progress } = is.phases[id]!;
      return { spec, phase: id, how: howFar(is.phases[id]!), for: report(progress) };
    });
  });
}

// Phases that got equally far for the same reason make one line.
function arrivedLines(arrived: readonly Arrival[]): string[] {
  return [...Map.groupBy(arrived, (each) => [each.spec, each.how, each.for].join("\n")).values()].map((group) => {
    const { spec, how, for: why } = group[0]!, phases = [...new Set(group.flatMap(({ phase }) => phase ?? []))];
    return phases.length ? `${isNow(phases, spec, how)} ${phases.length === 1 ? why : why.replace(/ it\.$/, " them.").replace(" it is ", " they are ")}` : `${spec} is ${how}. ${why}`;
  });
}

// A phase of another spec that it waits for has another plan.
function neededPlanNews(compared: Comparison): string[] {
  const { listener, heard, now } = compared;
  return [...new Set(needsOf(compared).flatMap(({ need: { spec, phases }, name }) => {
    const was = heard.specs[spec], is = now.heard.specs[spec];
    if (phases === undefined || spec === listener.spec || !was || !is) return [];
    const ids = phasesInRef(phases, Object.keys(is.phases)).filter((id) => was.phases[id] && !isOwn(compared, spec, id));
    const only = ({ phases }: SpecHeard): SpecHeard => ({ phases: Object.fromEntries(ids.map((id) => [id, phases[id]!])) });
    const changes = planChanges(shapesOf(only(was)), shapesOf(only(is)));
    return changes.length ? [`${changedLine(compared, spec, changes)} ${name} waits for it.`] : [];
  }))];
}

function progressNews(compared: Comparison, was: SpecHeard, is: SpecHeard, told: ReadonlySet<string>): string[] {
  const { listener: { spec } } = compared;
  const moved = Object.keys(is.phases).filter((id) => was.phases[id] && was.phases[id].progress !== is.phases[id]!.progress && !told.has(id) && !isOwn(compared, spec, id));
  return [...Map.groupBy(moved, (id) => howFar(is.phases[id]!))].map(([how, ids]) => isNow(ids, spec, how));
}

// The needs that concern it, and how to name who waits.
function needsOf({ listener: { spec, phase }, now }: Comparison): { need: NeededWork; name: string }[] {
  return now.waitsFor.filter(({ by }) => phase === undefined || by === undefined || by === phase)
    .map((need) => ({ need, name: need.by === undefined ? `The spec ${spec}` : need.by === phase ? `Your phase ${need.by}` : `Phase ${need.by} of ${spec}` }));
}

const howFar = ({ progress, isTask }: PhaseHeard) => progress === "open" ? "open again" : isTask && progress === "on main" ? "finished" : progress;
const isAtLeast = (progress: Progress, step: Progress) => STEPS.indexOf(progress) >= STEPS.indexOf(step);

// A whole spec is as far as its last phase, unless its status says that it ended.
function wholeOf(spec: SpecHeard | undefined): { how: string; progress: Progress; isEnded: boolean } {
  const steps = Object.values(spec?.phases ?? {}).map(({ progress }) => STEPS.indexOf(progress));
  const progress = steps.length ? STEPS[Math.min(...steps)]! : "open", status = spec?.status;
  return status !== undefined && ENDED.has(status) ? { how: `marked "${status}"`, progress, isEnded: true } : { how: progress, progress, isEnded: false };
}

const shapesOf = ({ phases }: SpecHeard) => Object.entries(phases).map(([id, { pr, needs, tasks }]) => ({ id, ...(pr !== undefined && { pr }), needs, tasks: Object.entries(tasks).map(([task, text]) => ({ id: task, text })) }));

function namesOf(authors: readonly (Authors | undefined)[]): string {
  const known = authors.flatMap((each) => each ?? []), others = [...new Set(known.flatMap((each) => each.others))];
  return others.length ? listed([...others, ...known.some(({ self }) => self) ? ["this session"] : []]) : "";
}

const isNow = (phases: readonly string[], spec: string, how: string) => phases.length === 1 ? `Phase ${phases[0]} of ${spec} is ${how}.` : `Phases ${listed(phases)} of ${spec} are ${how}.`;
const listed = (words: readonly string[]) => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
const inOneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const short = (text: string) => inOneLine(text).length > MOST_WORDS ? `${inOneLine(text).slice(0, MOST_WORDS)}…` : inOneLine(text);
