import { specCard, type SpecCardSeed } from "../cards/spec-card";
import type { QuestionDoc } from "../questions/question-doc";
import type { RecordPlan } from "../record/write";
import type { PhaseDoc } from "./docs/phase-doc";
import { missingPrDocs, type PrDoc } from "./docs/pr-doc";
import type { SpecDoc } from "./docs/spec-doc";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath } from "./kinds";
import { readWritablePlan } from "./state-source";

export const JOIN_MAX_OPS = 2000;

interface NewSpec {
  spec: SpecDoc;
  phases: readonly PhaseDoc[];
  prs?: readonly PrDoc[];
  questions?: readonly QuestionDoc[];
  card?: SpecCardSeed;
}

// `spec.json` is a create: of two machines writing a spec at once, the second finds it and changes nothing.
// The spec's card lands in the same batch when no card covers it, so a spec on layout 4 always has one.
export function newSpecPlan({ spec, phases, prs, questions, card }: NewSpec, verb: string): RecordPlan {
  return (view) => {
    if (view.version(specDocPath(spec.name)) !== undefined) {
      if (!readWritablePlan(view, spec.name)) return { refused: `cannot verify the existing board plan for ${spec.name}` };
      return { unchanged: true };
    }
    return {
      ops: [
        { op: "create", path: specDocPath(spec.name), doc: spec },
        ...phases.map((phase) => ({ op: "create" as const, path: phaseDocPath(spec.name, phase.id), doc: phase })),
        ...(prs ?? missingPrDocs(spec.name, phases, () => false)).map((doc) => ({ op: "create" as const, path: prDocPath(spec.name, doc.group), doc })),
        ...(questions ?? []).map((doc) => ({ op: "create" as const, path: questionDocPath(spec.name, doc.id), doc })),
        ...(card ? (specCard(view, spec.name, card, spec.joinedAt)?.ops ?? []) : []),
      ],
      message: `record: ${verb} ${spec.name}`,
    };
  };
}
