import { isDeepStrictEqual } from "node:util";
import type { SpecCardSeed } from "../cards/spec-card";
import { withoutUndefined } from "../core/read-fields";
import { draftWaitProblems, type WaitGraph } from "../ready/work-waits";
import { namedSpecs } from "../record/change-kinds";
import { isPlainObject } from "../record/document";
import type { RecordRead } from "../record/read";
import type { RecordPlan } from "../record/write";
import { readPhaseDoc, type PhaseDoc } from "./docs/phase-doc";
import { readSpecDoc, type SpecDoc } from "./docs/spec-doc";
import { newSpecPlan } from "./new-spec";
import { boardWaits } from "./wait-graph";

// The plan of a new spec, as it waits to be sent: the finished documents, and what its card will say.
export interface NewPlan {
  spec: string;
  plan: SpecDoc;
  phases: PhaseDoc[];
  card: SpecCardSeed;
}

export function readNewPlan(args: unknown): NewPlan | undefined {
  if (!isPlainObject(args) || typeof args.spec !== "string" || !Array.isArray(args.phases) || !isPlainObject(args.card) || typeof args.card.title !== "string") return;
  const plan = readSpecDoc(args.plan).doc, phases = args.phases.flatMap((phase) => readPhaseDoc(phase).doc ?? []);
  if (!plan || plan.name !== args.spec) return;
  const { title, quote, priority, due, createdAt } = args.card;
  const saved = { spec: args.spec, plan, phases, card: withoutUndefined({ title, quote, priority, due, createdAt }) as SpecCardSeed };
  return isDeepStrictEqual(saved, args) ? saved : undefined;
}

// With its card, when no other card covers the spec by then. A plan that is there is somebody else's: whether this one arrived
// is known by its marker.
export function deliveredNewPlan({ spec, plan, phases, card }: NewPlan): RecordPlan {
  const create = newSpecPlan({ spec: plan, phases, card }, "plan");
  return (view) => {
    const planned = create(view);
    return "unchanged" in planned ? { refused: `${spec} already has another plan on the board` } : planned;
  };
}

// As people here see it before it is sent. Its card gets a number only on the board, so nobody edits one under a number that
// somebody else can take.
export function shownNewPlan(saved: NewPlan): RecordPlan {
  const deliver = deliveredNewPlan(saved);
  return (view) => {
    const planned = deliver(view);
    return "ops" in planned ? { ...planned, ops: planned.ops.filter(({ path }) => path.startsWith("specs/")) } : planned;
  };
}

// The specs whose plan waits here to be sent. Their card comes with it.
export const newPlansIn = (record: RecordRead): ReadonlySet<string> =>
  new Set(record.kind === "read" ? record.unsent?.flatMap((change) => change.command === "newPlan" ? namedSpecs(change) : []) : []);

// For whoever saves it. What it waits for is no reason to lose a whole plan on the way.
export function withKnownWaits(plan: RecordPlan, { spec, phases }: Pick<NewPlan, "spec" | "phases">, files?: WaitGraph): RecordPlan {
  return (view) => {
    const problems = draftWaitProblems(boardWaits(view, files), spec, phases);
    return problems.length ? { refused: problems.join("; ") } : plan(view);
  };
}
