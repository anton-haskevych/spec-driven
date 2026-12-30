import { hostname } from "node:os";
import { gitAt, type Git } from "../core/git";
import { recordPortsOf } from "../sync/write-ports";
import { knownDefaultBranch } from "../mainline/default-branch";
import type { ChangeKindName } from "../record/change-kinds";
import type { ChangesHere, SavedHere } from "../record/changes-here";
import type { RecordPort } from "../record/ref";
import type { SavedChange, Saving } from "../record/unsent";
import type { RecordPlan } from "../record/write";
import { once, sessionFactsOf, treeFolder } from "../sessions/facts";
import { boardWriter } from "../sessions/facts";
import type { SessionActor } from "../sessions/session-doc";
import type { SessionFacts } from "../sessions/stamp";
import { planning } from "./intents";
import { corrections } from "./displaced-changes";
import { crewId } from "../runtime/identity";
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
  // What this session stamps on its document, read from the checkout once, on the first write.
  sessionFacts: () => SessionFacts | undefined;
}

export const NO_ORIGIN: PhaseOutcome = { kind: "refused", reason: "This repo has no origin; the board's record lives there." };

export function recordWorld(projectDir: string, deps: PhaseDeps): RecordWorld {
  const git = gitAt(projectDir, deps.runner);
  const branch = knownDefaultBranch(git);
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
    sessionFacts: once(() => sessionFactsOf(git, ref, tree, host)),
  };
}

// What a command changes on the board. It is saved here at once and sent by itself.
export async function saveRecordChange(world: RecordWorld, command: ChangeKindName, args: unknown, plan: RecordPlan, saving?: Saving): Promise<RecordWrite | undefined> {
  const written = saveChangeOf(world, command, args, plan, saving);
  if (written?.kind === "saved") await written.send?.();
  return written;
}

// Undefined: this repository has no origin.
export function saveChangeOf(world: RecordWorld, command: ChangeKindName, args: unknown, plan: RecordPlan, saving?: Saving): RecordWrite | undefined {
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  if (!world.changes) return;
  const { change, settles } = signedChange(world, command, args);
  return world.changes.save(change, plan, planning, { settles, ...saving });
}

// With who makes it. `settles`: the displaced changes that it corrects.
export function signedChange({ actor, changes, tree, sessionFacts }: RecordWorld, command: ChangeKindName, args: unknown): { change: SavedChange; settles: number[] } {
  const facts = sessionFacts(), reader = actor ? crewId(actor.ref) : `tree ${tree}`;
  return { change: { command, args, ...(actor && { actor }), ...(facts && { facts }) }, settles: changes ? corrections(changes, command, args, reader) : [] };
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
