import { affectsSpec } from "../../close/board";
import { gitAt } from "../../core/git";
import { prerequisiteRefs } from "../../core/phase-edges";
import { normalizedRef, parseRef } from "../../core/phase-ref";
import type { CrewDeps } from "../../crew/deps";
import { readPlansAt } from "../../plan/read-plans";
import { recordViewOf } from "../../record/read";
import type { UnsentChange } from "../../record/unsent";
import { sendAndWait } from "../../plan/send-first";

// Without a spec: the crew of the whole board, which can start anything. Without a phase: any of the spec.
interface Starting {
  root: string;
  deps: CrewDeps;
  spec?: string;
  phase?: string;
}

// Before a start reads the board: what it depends on goes to the remote. Answers with what could not. Whatever is saved
// after this neither holds the start nor stops it, so nobody asks again. Undefined: nobody can tell from here.
export async function sendBeforeStart(starting: Starting): Promise<readonly UnsentChange[] | undefined> {
  const { root, deps } = starting;
  return sendAndWait(gitAt(root, deps.runner), deps, () => dependsOn(starting));
}

function dependsOn({ root, deps, spec, phase }: Starting): (change: UnsentChange) => boolean {
  if (spec === undefined) return () => true;
  const plans = readPlansAt(root, deps, deps.now());
  const view = recordViewOf((plans.published ?? plans).record);
  const phases = plans.joined(spec)?.phases.filter(({ id }) => phase === undefined || id === phase) ?? [];
  const specs = new Set([spec, ...phases.flatMap((edges) => prerequisiteRefs(edges)).map((ref) => parseRef(normalizedRef(ref)).target)]);
  // One that nobody can place goes too.
  return (change) => [...specs].some((name) => affectsSpec(change, name, view) !== false);
}
