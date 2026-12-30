import { isDeepStrictEqual } from "node:util";
import type { WorkKind } from "../../core/work-kind";
import { isWorkKind } from "../../core/work-kind";
import type { WaitGraph } from "../../ready/work-waits";
import { isPlainObject } from "../../record/document";
import type { RecordView } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import type { PhaseDoc } from "../docs/phase-doc";
import { completePlan, readWritablePlan, type JoinedPlan } from "../state-source";
import { boardWaits } from "../wait-graph";
import { bringing } from "../ops/placed";
import { decideRevision } from "./decision";
import { revisionOps } from "./record-ops";
import { operationOf } from "./transfer";
import { readRequests, type SpecRequests } from "../requested";
import { readSteps, type LeftOut, type Step } from "./steps";

// An agreed revision of plans on the board, as it waits to be sent. It is applied to the board as it is by then.
export interface SavedRevision {
  spec: string;
  also: string[];
  steps: Step[];
  order?: unknown[];
  // The reviewed preview it comes from. It also marks the change, so asking twice makes one.
  request: string;
  // The phases that its waits name in plans that are still in files. Nobody can read those when it is sent.
  filePlans: { spec: string; phases: FilePhase[] }[];
  // What the user asked for, by the guides when it was saved. Nobody can read those when it is sent.
  requested?: SpecRequests[];
}

export interface FilePhase { id: string; code: boolean; work?: WorkKind }

export function readRevision(args: unknown): SavedRevision | undefined {
  if (!isPlainObject(args)) return;
  const { spec, also, order, request, filePlans, requested } = args, steps = readSteps(args.steps);
  if (typeof spec !== "string" || typeof request !== "string" || !steps || !Array.isArray(also) || !also.every(name => typeof name === "string")) return;
  if ((order !== undefined && !Array.isArray(order)) || !Array.isArray(filePlans) || !filePlans.every(isFilePlan)) return;
  if (requested !== undefined && (!Array.isArray(requested) || !requested.every(isSpecRequests))) return;
  const saved = { spec, also, steps, ...(order && { order }), request, filePlans, ...(requested && { requested }) };
  return isDeepStrictEqual(saved, args) ? saved : undefined;
}

const isSpecRequests = (value: unknown): value is SpecRequests => isPlainObject(value) && typeof value.spec === "string" && readRequests(value.requests) !== undefined
  && Array.isArray(value.promised) && value.promised.every(id => typeof id === "string");

const isFilePlan = (value: unknown) => isPlainObject(value) && typeof value.spec === "string" && Array.isArray(value.phases) && value.phases.every(phase =>
  isPlainObject(phase) && typeof phase.id === "string" && typeof phase.code === "boolean" && (phase.work === undefined || isWorkKind(phase.work)));

export interface RevisionSeen { version: number; added: { spec: string; phase: PhaseDoc }[]; left: LeftOut[] }

// Guides and plans in files that name one of its phases were checked at the preview.
export function savedRevisionPlan({ spec, also, steps, order, request, filePlans, requested }: SavedRevision, see: (seen: RevisionSeen) => void = () => {}): RecordPlan {
  const places = steps.flatMap(({ change, phases = [] }) => phases.map(({ id }) => ({ spec: String(operationOf(change).body.fromSpec ?? spec), id })));
  return bringing(places, view => {
    const before = new Map<string, JoinedPlan>();
    for (const name of [spec, ...also]) {
      const plan = readWritablePlan(view, name);
      if (!plan || !completePlan(plan, name)) return { refused: `${name} is not on the board` };
      before.set(name, plan);
    }
    try {
      const { after, left, held } = decideRevision(before, spec, { steps, order, isLater: true, requested }, waitsOn(view, filePlans), new Map());
      const ops = revisionOps(view, before, after, request);
      const added = [...after].flatMap(([name, { phases }]) => phases.filter(p => !before.get(name)!.phases.some(old => old.id === p.id)).map(phase => ({ spec: name, phase })));
      see({ version: before.get(spec)!.spec.planVersion + (ops.length ? 1 : 0), added, left });
      if (!ops.length) return left.length ? { refused: `nothing of it is left to change: ${left.map(({ text }) => text).join("; ")}` } : { unchanged: true };
      return { ops, message: "record: revise " + [spec, ...also].join(", "), ...(held[0] && { hold: held[0] }), ...(left.length && { said: left.map(({ text, ...where }) => ({ ...where, text: `your revision of ${spec} left something out: ${text}.` })) }) };
    } catch (error) {
      return { refused: error instanceof Error ? error.message : String(error) };
    }
  });
}

function waitsOn(view: RecordView, filePlans: SavedRevision["filePlans"]): WaitGraph {
  return boardWaits(view, new Map(filePlans.map(({ spec, phases }) => [spec, phases.map(phase => ({ ...phase, needs: [] }))])));
}
