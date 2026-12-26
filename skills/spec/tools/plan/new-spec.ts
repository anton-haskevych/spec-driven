import { boardWaits } from "./wait-graph";
import { draftWaitProblems, type WaitGraph } from "../ready/work-waits";
import { specCard, type SpecCardSeed } from "../cards/spec-card";
import type { QuestionDoc } from "../questions/question-doc";
import type { RecordPlan } from "../record/write";
import type { PhaseDoc } from "./docs/phase-doc";
import { missingPrDocs, type PrDoc } from "./docs/pr-doc";
import type { SpecDoc } from "./docs/spec-doc";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath, unjoinedPath } from "./kinds";
import { readWritablePlan } from "./state-source";

export const JOIN_MAX_OPS = 2000;

interface NewSpec {
  exported?: true;
  spec: SpecDoc;
  phases: readonly PhaseDoc[];
  prs?: readonly PrDoc[];
  questions?: readonly QuestionDoc[];
  card?: SpecCardSeed;
}

// `spec.json` is a create: of two machines writing a spec at once, the second finds it and changes nothing.
// The spec's card lands in the same batch when no card covers it, so a spec on layout 4 always has one.
export function newSpecPlan({ spec, phases, prs, questions, card, exported }: NewSpec, verb: "plan" | "join" | "upkeep", files?: WaitGraph): RecordPlan {
  return (view) => {
    if (view.version(specDocPath(spec.name)) !== undefined) {
      if (!readWritablePlan(view, spec.name)) return { refused: `cannot verify the existing board plan for ${spec.name}` };
      return { unchanged: true };
    }
    const marker = unjoinedPath(spec.name);
    const unjoined = view.version(marker) !== undefined;
    if ((unjoined && !exported) || (verb !== "join" && (unjoined || exported)))
      return { refused: spec.name + " was deliberately exported" };
    if (verb === "plan") {
      const problems = draftWaitProblems(boardWaits(view, files), spec.name, phases);
      if (problems.length) return { refused: problems.join("; ") };
    }
    const made = card && specCard(view, spec.name, card, spec.joinedAt, spec);
    if (made && "refused" in made) return made;
    return {
      ops: [
        ...(unjoined ? [{ op: "delete" as const, path: marker }] : []),
        { op: "create", path: specDocPath(spec.name), doc: spec },
        ...phases.map((phase) => ({ op: "create" as const, path: phaseDocPath(spec.name, phase.id), doc: phase })),
        ...(prs ?? missingPrDocs(spec.name, phases, () => false)).map((doc) => ({ op: "create" as const, path: prDocPath(spec.name, doc.group), doc })),
        ...(questions ?? []).map((doc) => ({ op: "create" as const, path: questionDocPath(spec.name, doc.id), doc })),
        ...(made?.ops ?? []),
      ],
      message: `record: ${verb} ${spec.name}`,
    };
  };
}
