import { hostname } from "node:os";
import { gitAt, type Git } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { defaultBranch } from "../core/run";
import type { ChangesHere, SavedHere } from "../record/changes-here";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { once, sessionFactsOf, treeFolder } from "../sessions/facts";
import { boardWriter } from "../sessions/facts";
import type { SessionActor } from "../sessions/session-doc";
import type { SessionFacts } from "../sessions/stamp";
import { planning } from "./intents";
import { pushGate } from "./push-gate";
import type { PushGate } from "../publish/push";
import type { PhaseDeps, PhaseOutcome } from "./phase-writer";

export type RecordWrite = SavedHere;

// What a command writing the record needs from this checkout.
export interface RecordWorld {
  git: Git;
  defaultBranch?: string;
  port?: RecordPort;
  changes?: ChangesHere;
  actor?: SessionActor;
  identityProblem?: string;
  tree: string;
  now: Date;
  gate: PushGate;
  // What this session stamps on its document, read from the checkout once, on the first write.
  sessionFacts: () => SessionFacts | undefined;
  // What people saw before the change, and what they see with it.
  watch?: (view: RecordView) => void;
  onSaved?: (view: RecordView) => void;
}

export const NO_ORIGIN: PhaseOutcome = { kind: "refused", reason: "This repo has no origin; the board's record lives there." };

export function recordWorld(projectDir: string, deps: PhaseDeps): RecordWorld {
  const git = gitAt(projectDir, deps.runner);
  const branch = defaultBranch(projectDir, deps.runner);
  const ports = recordPortsOf(git, deps);
  const { ref, problem: identityProblem } = boardWriter(deps);
  const host = hostname();
  const tree = treeFolder(git, projectDir);
  return {
    git,
    ...(branch ? { defaultBranch: branch } : {}),
    ...(ports && { port: ports.port, ...(ports.changes && { changes: ports.changes }) }),
    ...(ref ? { actor: { ref, host } } : {}),
    ...(identityProblem ? { identityProblem } : {}),
    tree,
    now: deps.now(),
    gate: pushGate(projectDir, deps),
    sessionFacts: once(() => sessionFactsOf(git, ref, tree, host)),
  };
}

// What a command changes on the board. It is saved here at once and sent by itself.
export async function saveRecordChange(world: RecordWorld, command: string, args: unknown, plan: RecordPlan): Promise<RecordWrite | undefined> {
  const written = saveChangeOf(world, command, args, plan);
  if (written?.kind === "saved") await written.send?.();
  return written;
}

// Undefined: this repository has no origin.
export function saveChangeOf(world: RecordWorld, command: string, args: unknown, plan: RecordPlan): RecordWrite | undefined {
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  const { watch, actor } = world, facts = world.changes && world.sessionFacts();
  const watched: RecordPlan = watch ? (view) => (watch(view), plan(view)) : plan;
  const written = world.changes?.save({ command, args, ...(actor && { actor }), ...(facts && { facts }) }, watched, planning);
  if (written?.kind === "saved") world.onSaved?.(written.view);
  return written;
}

export const NOT_SENT = "saved here, not sent yet";

// On the first line. What follows it is advice.
export const asSaved = (line: string) => line.replace(/$/m, ` · ${NOT_SENT}`);

// The store's refusals, as one command line: `<action>: refused, nothing written. <reason>`.
export function storeRefusal(written: Exclude<RecordWrite, { kind: "saved" | "unchanged" }>, retry: string): Extract<PhaseOutcome, { kind: "refused" }> {
  if (written.kind === "invalid") return { kind: "refused", reason: written.problems.join("; ") };
  if (written.kind === "conflict") return { kind: "refused", reason: `${written.path} changed while it was written; ${retry}.` };
  return { kind: "refused", reason: written.reason };
}
