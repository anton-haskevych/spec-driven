import { validReasons } from "../core/wait-reasons";
import { isWorkKind } from "../core/work-kind";
import { isDeepStrictEqual } from "node:util";
import type { ChangePlanners } from "../record/next-group";
import type { SessionActor } from "../sessions/session-doc";
import { isGateKind } from "../core/gate";
import { isPlainObject } from "../record/document";
import type { RecordPlan } from "../record/write";
import { branchPushPlan, type BranchPushIntent } from "./ops/branch-push";
import { confirmRelease, type Confirmation } from "./ops/confirm-release";
import { addEdit, type AddIntent } from "./ops/add";
import { planChangePlan, phaseStatePlan, type ChangeSeen } from "./ops/change";
import { bringing, type Placed } from "./ops/placed";
import { moveEdit, type MoveIntent } from "./ops/move";
import { deployedEdit, matchesNoteAuthor, noteEdit, parkEdit, unparkEdit, type DeployedIntent, type NoteIntent, type ParkIntent, type UnparkIntent } from "./ops/phase-state";
import { readBasedOn } from "./ops/note-baseline";
import type { PhaseFields } from "../phases/set";
import { setEdit, type SetIntent } from "./ops/set";
import { splitEdit, type SplitIntent } from "./ops/split";
import { coveredTaskEdit, taskEdit, type CoveredTaskIntent, type TaskIntent } from "./ops/task";
import { readRequests } from "./requested";
import { answerPlan, askPlan, type AnswerIntent, type AskIntent } from "../questions/plans";

type See = (seen: ChangeSeen) => void;
type Fields = Record<string, unknown>;

// One row per plan command: how a saved intent reads back, and the plan it runs against a tip.
interface PlanIntent<T> {
  read(args: Fields): T | undefined;
  plan(intent: T, see?: See, actor?: SessionActor): RecordPlan;
}

export interface PlanIntents {
  add: PlanIntent<AddIntent>;
  addWork: PlanIntent<AddIntent>;
  split: PlanIntent<SplitIntent>;
  splitWork: PlanIntent<SplitIntent<string>>;
  addPlaced: PlanIntent<AddIntent & { at: Placed }>;
  splitPlaced: PlanIntent<SplitIntent<string> & { at: Placed[] }>;
  moveWork: PlanIntent<MoveIntent>;
  move: PlanIntent<MoveIntent>;
  set: PlanIntent<SetIntent>;
  setWork: PlanIntent<SetIntent>;
  task: PlanIntent<TaskIntent>;
  taskCovered: PlanIntent<CoveredTaskIntent>;
  "confirm-release": PlanIntent<Confirmation>;
  deployed: PlanIntent<DeployedIntent>;
  park: PlanIntent<ParkIntent>;
  unpark: PlanIntent<UnparkIntent>;
  ask: PlanIntent<AskIntent>;
  answer: PlanIntent<AnswerIntent>;
  note: PlanIntent<NoteIntent>;
  pushed: PlanIntent<BranchPushIntent>;
}

export type PlanCommand = keyof PlanIntents;

const moveTasks: PlanIntent<MoveIntent> = {
  read: a => withSpec(a, { tasks: texts(a.tasks), to: text(a.to), from: optional(a.from, text) }),
  plan: (i, see) => planChangePlan(i.spec, "move", moveEdit(i), see),
};

const setPhase: PlanIntent<SetIntent> = {
  read: a => withSpec(a, { phase: text(a.phase), fields: fieldsOf(a.fields) }),
  plan: (i, see) => planChangePlan(i.spec, "set", setEdit(i), see),
};

export const PLAN_INTENTS: PlanIntents = {
  add: {
    read: readAdd,
    plan: (i, see) => planChangePlan(i.spec, "add", addEdit(i, "legacy"), see),
  },
  addWork: {
    read: readAdd,
    plan: (i, see) => planChangePlan(i.spec, "add", addEdit(i), see),
  },
  split: {
    read: (a) => withSpec(a, { id: text(a.id), titles: texts(a.titles), items: positionLists(a.items) }),
    plan: (i, see) => planChangePlan(i.spec, "split", splitEdit(i), see),
  },
  splitWork: {
    read: a => withSpec(a, { id: text(a.id), titles: texts(a.titles), items: taskLists(a.items) }),
    plan: (i, see) => planChangePlan(i.spec, "split", splitEdit(i), see),
  },
  addPlaced: {
    read: (a) => { const read = readAdd(a), at = placed(a.at); return read && at && { ...read, at }; },
    plan: (i, see) => bringing([{ spec: i.spec, id: i.at.id }], planChangePlan(i.spec, "add", addEdit(i), see)),
  },
  splitPlaced: {
    read(a) {
      const read = withSpec<{ id: string; titles: string[]; items: string[][] }>(a, { id: text(a.id), titles: texts(a.titles), items: taskLists(a.items) });
      const at = Array.isArray(a.at) ? a.at.flatMap((each) => placed(each) ?? []) : [];
      return read && at.length === read.titles.length ? { ...read, at } : undefined;
    },
    plan: (i, see) => bringing(i.at.map(({ id }) => ({ spec: i.spec, id })), planChangePlan(i.spec, "split", splitEdit(i), see)),
  },
  move: moveTasks,
  moveWork: moveTasks,
  set: setPhase,
  setWork: setPhase,
  task: {
    read: (a) => taskIntentOf(a),
    plan: (i, see) => planChangePlan(i.spec, "task", taskEdit(i), see),
  },
  taskCovered: {
    read: ({ requested, ...a }) => { const read = taskIntentOf(a), requests = readRequests(requested); return read && requests && { ...read, requested: requests }; },
    plan: (i, see) => planChangePlan(i.spec, "task", coveredTaskEdit(i), see),
  },
  "confirm-release": {
    read: a => withSpec(a, { phase: text(a.phase), day: text(a.day), coverage: text(a.coverage), gate: optional(a.gate, text), pr: optional(a.pr, text), merge: optional(a.merge, text) }),
    plan: confirmRelease,
  },
  deployed: {
    read: (a) => withSpec(a, { phase: text(a.phase), day: text(a.day) }),
    plan: (i, see) => phaseStatePlan(i.spec, "deployed", i.phase, deployedEdit(i), see),
  },
  park: {
    read: (a) => withSpec(a, { phase: text(a.phase), question: text(a.question), recommend: optional(a.recommend, text), at: text(a.at) }),
    plan: (i, see) => phaseStatePlan(i.spec, "park", i.phase, parkEdit(i), see),
  },
  unpark: {
    read: (a) => withSpec(a, { phase: text(a.phase), answer: text(a.answer), at: text(a.at) }),
    plan: (i, see) => phaseStatePlan(i.spec, "unpark", i.phase, unparkEdit(i), see),
  },
  ask: {
    read: (a) => withSpec(a, { phase: text(a.phase), question: text(a.question), recommend: optional(a.recommend, text), at: text(a.at), by: text(a.by), ...(a.fromCloud === true && { fromCloud: true }) }),
    plan: (i, see) => askPlan(i, see),
  },
  answer: {
    read: (a) => withSpec(a, { id: optional(a.id, text), phase: optional(a.phase, text), text: text(a.text), by: text(a.by), at: text(a.at), ifVersion: optional(a.ifVersion, text) }),
    plan: (i, see) => answerPlan(i, see),
  },
  note: {
    read: (a) => withSpec(a, { phase: text(a.phase), note: optional(a.note, text), at: text(a.at), by: text(a.by), basedOn: optional(a.basedOn, (value) => readBasedOn(value) ?? MISSING) }),
    plan: (i, see, actor) => phaseStatePlan(i.spec, "note", i.phase, noteEdit(i, actor), see),
  },
  pushed: {
    read: (a) => withSpec(a, { cutFrom: text(a.cutFrom), from: text(a.from), to: text(a.to), by: pusher(a.by) }),
    plan: (i) => branchPushPlan(i),
  },
};

// Undefined for one that can't be read: nobody guesses what it meant.
export function planIntentPlanner(command: PlanCommand): ChangePlanners[string] {
  return (args, actor) => {
    const row = PLAN_INTENTS[command] as PlanIntent<unknown>;
    if (!isPlainObject(args) || (command === "note" && !matchesNoteAuthor(args.by, actor))) return;
    const intent = row.read(args);
    return intent === undefined || !isDeepStrictEqual(intent, args) ? undefined : row.plan(intent, undefined, actor);
  };
}

export function readNoteIntent(args: unknown): NoteIntent | undefined {
  const intent = isPlainObject(args) ? PLAN_INTENTS.note.read(args) : undefined;
  return isDeepStrictEqual(intent, args) ? intent : undefined;
}

const MISSING = Symbol("missing");
type Read<T> = T | typeof MISSING;

// Every field read; one missing or malformed one makes the whole intent unreadable.
function withSpec<T extends Record<string, unknown>>(args: Fields, fields: { [K in keyof T]: Read<T[K]> }): ({ spec: string } & T) | undefined {
  const spec = text(args.spec);
  const values = Object.entries(fields);
  if (spec === MISSING || values.some(([, value]) => value === MISSING)) return undefined;
  return { spec, ...Object.fromEntries(values.filter(([, value]) => value !== undefined)) } as { spec: string } & T;
}

function text(value: unknown): Read<string> {
  return typeof value === "string" && value !== "" ? value : MISSING;
}

function optional<T>(value: unknown, read: (value: unknown) => Read<T>): Read<T | undefined> {
  return value === undefined ? undefined : read(value);
}

function pusher(value: unknown): Read<BranchPushIntent["by"]> {
  if (value === "sitter") return value;
  if (!isPlainObject(value)) return MISSING;
  const lane = text(value.lane);
  const phase = optional(value.phase, text);
  return lane === MISSING || phase === MISSING ? MISSING : { lane, ...(phase === undefined ? {} : { phase }) };
}

function texts(value: unknown): Read<string[]> {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : MISSING;
}

function taskLists(value: unknown): Read<string[][]> {
  return Array.isArray(value) && value.every(list => texts(list) !== MISSING) ? value : MISSING;
}

function positionLists(value: unknown): Read<number[][]> {
  const ok = Array.isArray(value) && value.every((list) => Array.isArray(list) && list.every((n) => Number.isInteger(n) && n > 0));
  return ok ? (value as number[][]) : MISSING;
}

function placed(value: unknown): Placed | undefined {
  return isPlainObject(value) && typeof value.id === "string" && value.id && typeof value.file === "string" && value.file ? { id: value.id, file: value.file } : undefined;
}

function readAdd(a: Fields) {
  return withSpec<Omit<AddIntent, "spec">>(a, { title: text(a.title), after: optional(a.after, text), edges: edgesOf(a.edges), tasks: texts(a.tasks) });
}

function edgesOf(value: unknown): Read<AddIntent["edges"]> {
  if (!isPlainObject(value)) return MISSING;
  const lists = ["needs", "needsMerged", "needsDeployed", "sameFilesAs"].map((key) => [key, optional(value[key], texts)] as const);
  const pr = optional(value.pr, text);
  const why = value.why;
  if (why !== undefined && !validReasons(why)) return MISSING;
  const work = value.work;
  if (work !== undefined && !isWorkKind(work)) return MISSING;
  if (value.gate !== undefined && !isGateKind(value.gate)) return MISSING;
  const code = value.code === undefined || typeof value.code === "boolean" ? value.code : MISSING;
  if (pr === MISSING || code === MISSING || lists.some(([, list]) => list === MISSING)) return MISSING;
  return Object.fromEntries([...lists, ["pr", pr], ["code", code], ["work", work], ["why", why], ["gate", value.gate]].filter(([, field]) => field !== undefined));
}

function fieldsOf(value: unknown): Read<PhaseFields> {
  if (!isPlainObject(value)) return MISSING;
  const needs = optional(value.needs, texts);
  const needsMerged = optional(value.needsMerged, texts);
  const needsDeployed = optional(value.needsDeployed, texts);
  const sameFilesAs = optional(value.sameFilesAs, texts);
  const pr = value.pr === null ? null : optional(value.pr, text);
  const gate = value.gate === null || value.gate === undefined || isGateKind(value.gate) ? value.gate : MISSING;
  const title = optional(value.title, text);
  const outcome = value.outcome === undefined || typeof value.outcome === "string" ? value.outcome : MISSING;
  const why = value.why;
  if (why !== undefined && !validReasons(why)) return MISSING;
  const work = value.work;
  if (work !== undefined && !isWorkKind(work)) return MISSING;
  const fields = { work, why, needs, needsMerged, needsDeployed, sameFilesAs, pr, gate, title, outcome };
  if (Object.values(fields).some((field) => field === MISSING)) return MISSING;
  return Object.fromEntries(Object.entries(fields).filter(([, field]) => field !== undefined));
}

function taskIntentOf(a: Fields): TaskIntent | undefined {
  if (a.action === "add") return withSpec(a, { phase: text(a.phase), action: "add" as const, texts: texts(a.texts) });
  const target = { phase: text(a.phase), task: text(a.task), ifText: optional(a.ifText, text) } as const;
  if (a.action === "edit") return withSpec(a, { ...target, action: "edit" as const, text: text(a.text) });
  if (a.action === "drop") return withSpec(a, { ...target, action: "drop" as const });
  return undefined;
}
