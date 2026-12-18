import { scopedLegacyWriter } from "../workspaces/coordination";
import { hostname } from "node:os";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { defaultBranch } from "../core/run";
import { listOutbox, outboxDir, sendIntent, type IntentRunners, type RecordWrite } from "../record/outbox";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { once, sessionFactsOf, treeFolder } from "../sessions/facts";
import { boardWriter, type BoardBinding } from "../sessions/board-writer";
import type { SessionActor } from "../sessions/session-doc";
import { withStamp, type SessionFacts } from "../sessions/stamp";
import { intentRunners } from "./intents";
import { validateRecordDoc } from "./kinds";
import type { PhaseDeps, PhaseOutcome } from "./phase-writer";

// What a command writing the record needs from this checkout.
export interface RecordWorld extends BoardBinding {
  git: Git;
  defaultBranch?: string;
  port?: RecordPort;
  outbox?: string;
  actor?: SessionActor;
  identityProblem?: string;
  tree: string;
  now: Date;
  runners: IntentRunners;
  // What this session stamps on its document, read from the checkout once, on the first write.
  sessionFacts: () => SessionFacts | undefined;
  // Shown each record the write planned against; the last one is the tip it landed on.
  watch?: (view: RecordView) => void;
  onIntentLanded?: (sha: string) => void;
}

export const NO_ORIGIN: PhaseOutcome = { kind: "refused", reason: "This repo has no origin; the board's record lives there." };

export function recordWorld(projectDir: string, deps: PhaseDeps): RecordWorld {
  const git = gitAt(projectDir, deps.runner);
  const common = gitCommonDir(git);
  const branch = defaultBranch(projectDir, deps.runner);
  const port = recordPortsOf(git, deps)?.port;
  const { ref, problem: identityProblem } = boardWriter(deps);
  const host = hostname();
  const tree = treeFolder(git, projectDir);
  return {
    git,
    boardSession: deps.boardSession,
    ...(branch ? { defaultBranch: branch } : {}),
    ...(port ? { port } : {}),
    ...(common.ok ? { outbox: outboxDir(common.value) } : {}),
    ...(ref ? { actor: { ref, host } } : {}),
    ...(identityProblem ? { identityProblem } : {}),
    tree,
    now: deps.now(),
    runners: intentRunners(git),
    sessionFacts: once(() => sessionFactsOf(git, ref, tree, host)),
  };
}

// One intent, sent after anything queued before it; `plan` is the caller's own run of it, so it can watch
// what the plan saw at the tip.
export async function sendRecordIntent(world: RecordWorld, command: string, args: unknown, plan: RecordPlan): Promise<RecordWrite | undefined> {
  if (world.identityProblem) return { kind: "refused", reason: world.identityProblem };
  if (!world.port || !world.outbox) return undefined;
  const { watch } = world;
  const watched: RecordPlan = watch ? (view) => (watch(view), plan(view)) : plan;
  const stamped = withStamp(watched, world.sessionFacts, world.now);
  const intent = { session: world.actor?.ref.id, actor: world.actor, command, args };
  if (scopedLegacyWriter()?.startsWith("edit:") && listOutbox(world.outbox).length)
    return { kind: "refused", reason: "queued changes arrived before the scoped edit" };
  const written = await sendIntent(world.port, world.outbox, intent, world.runners, { validate: validateRecordDoc, boardSession: world.boardSession }, world.now, stamped);
  if (written.kind === "landed") world.onIntentLanded?.(written.tip);
  return written;
}

// The store's refusals, as one command line: `<action>: refused, nothing written. <reason>`.
export function storeRefusal(written: Extract<RecordWrite, { kind: "refused" | "failed" | "invalid" | "conflict" }>, retry: string): PhaseOutcome {
  if (written.kind === "invalid") return { kind: "refused", reason: written.problems.join("; ") };
  if (written.kind === "conflict") return { kind: "refused", reason: `${written.path} changed while it was written; ${retry}.` };
  return { kind: "refused", reason: written.reason };
}
