import { waitWords, type PhaseShape } from "./plan-diff";

// What a change replaced that its author had not seen. It refuses nothing: what arrives last counts, and both are told.

// What of a document is compared: of a phase its shape, of a spec the order of its phases.
export type DocShape = { spec: string } & ({ phase: PhaseShape } | { order: string[][] | undefined });
// By path. `seen` has only the documents that the author saw.
export type Shapes = ReadonlyMap<string, DocShape>;

// `what`: as people call it. It also finds the part in another version of the same document (`partOf`).
export interface Replaced { path: string; spec: string; phase?: string; what: string; was?: string }

const WAITS = "what it waits for", ORDER = "the order of the phases";
const TERMS = { "the title": "title", "the outcome": "outcome", "the kind of work": "work", "the gate": "gate", "the PR": "pr" } as const;

const wordsOf = (task: string) => `task ${task}`, homeOf = (task: string) => `the phase of task ${task}`;

type Three<T> = [seen: T, before: T, after: T];
// Somebody changed it after the author looked, and the change says something else.
const isLost = ([seen, before, after]: Three<string | undefined>) => before !== seen && before !== after;
const each3 = <T, U>([a, b, c]: Three<T>, to: (each: T) => U): Three<U> => [to(a), to(b), to(c)];

export function replacedBy(seen: Shapes, before: Shapes, after: Shapes): Replaced[] {
  const all: Three<Shapes> = [seen, before, after];
  return [...[...seen.keys()].flatMap((path) => {
    const docs = each3(all, (shapes) => shapes.get(path));
    return [...termsReplaced(path, docs), ...orderReplaced(path, docs)];
  }), ...tasksReplaced(all)];
}

// One part of a document as text, to find the version that last changed it.
export function partOf(doc: DocShape | undefined, what: string): string | undefined {
  if (!doc) return undefined;
  if (!("phase" in doc)) return what === ORDER ? doc.order?.map((group) => group.join(" = ")).join(" then ") : undefined;
  const { phase } = doc;
  if (what === WAITS) return waitWords(phase).join(" · ") || undefined;
  if (what in TERMS) return phase[TERMS[what as keyof typeof TERMS]];
  const task = phase.tasks.find(({ id }) => what === wordsOf(id) || what === homeOf(id));
  return task && (what === wordsOf(task.id) ? task.text : phase.id);
}

function termsReplaced(path: string, docs: Three<DocShape | undefined>): Replaced[] {
  const phases = docs.flatMap((doc) => doc && "phase" in doc ? [doc.phase] : []), [seen, before, after] = phases;
  if (!seen || !before || !after) return [];
  const waits = each3([seen, before, after], waitsIn), names = new Set(waits.flatMap((each) => [...each.keys()]));
  const lost = [...Object.keys(TERMS).filter((what) => isLost(each3(docs, (doc) => partOf(doc, what)))), ...[...names].some((name) => isLost(each3(waits, (each) => each.get(name)))) ? [WAITS] : []];
  return lost.map((what) => ({ path, spec: docs[1]!.spec, phase: before.id, what, was: partOf(docs[1], what) }));
}

// Each wait by itself, because two people can add one each and both stay.
const waitsIn = ({ needs, needsMerged = [], needsDeployed = [], sameFilesAs = [], why = {} }: PhaseShape) =>
  new Map([...Object.entries({ needs, needsMerged, needsDeployed, sameFilesAs }).flatMap(([kind, ids]) => ids.map((id) => [`${kind} ${id}`, id] as const)), ...Object.entries(why).map(([ref, reason]) => [`why ${ref}`, reason] as const)]);

// Phases that came or went meanwhile are no other order.
function orderReplaced(path: string, docs: Three<DocShape | undefined>): Replaced[] {
  const orders = each3(docs, (doc) => doc && "order" in doc ? doc.order : undefined);
  if (!orders[1]) return [];
  const isCommon = (id: string) => orders.every((order) => !order || order.flat().includes(id));
  const common = each3(orders, (order) => order && JSON.stringify(order.map((group) => group.filter(isCommon)).filter((group) => group.length)));
  return isLost(common) ? [{ path, spec: docs[1]!.spec, what: ORDER, was: partOf(docs[1], ORDER) }] : [];
}

// Over all phases, because a task can move.
function tasksReplaced(all: Three<Shapes>): Replaced[] {
  const [had, there, now] = each3(all, tasksIn), words = new Set([...now.values()].map(({ text }) => text));
  return [...there].flatMap(([key, { spec, id, phase, path, text }]) => {
    const was = had.get(key), is = now.get(key);
    // Nobody can say whether the author saw this one.
    if (!was && !all[0].has(path)) return [];
    // One that went to another spec has another number there and the same words.
    const lostWords = isLost([was?.text, text, is?.text]) && (is !== undefined || !words.has(text));
    const lostHome = was !== undefined && is !== undefined && isLost([was.phase, phase, is.phase]);
    return [...lostWords ? [{ path, spec, phase, what: wordsOf(id), was: text }] : [], ...lostHome ? [{ path, spec, phase, what: homeOf(id), was: phase }] : []];
  });
}

const tasksIn = (shapes: Shapes) => new Map([...shapes].flatMap(([path, doc]) =>
  "phase" in doc ? doc.phase.tasks.map(({ id, text }) => [`${doc.spec} ${id}`, { spec: doc.spec, id, phase: doc.phase.id, path, text }] as const) : []));
