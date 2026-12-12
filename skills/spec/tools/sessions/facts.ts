import { hostname } from "node:os";
import { basename } from "node:path";
import type { Env } from "../core/env";
import { authorName, type Git } from "../core/git";
import type { SessionRef } from "../runtime/sessions";
import type { RecordPlan } from "../record/write";
import { treeWork } from "../workspaces/changes";
import { boardRefusal, boardWriter, type BoardBinding } from "./board-writer";
import { withStamp, type SessionFacts } from "./stamp";

const UNKNOWN_PERSON = "unknown";

// Gathered from this checkout once per command; git trouble only drops the parts it can't answer.
export function sessionFactsOf(git: Git, ref: SessionRef | undefined, tree: string, host: string): SessionFacts | undefined {
  if (!ref) return undefined;
  const branch = git.out(["branch", "--show-current"]);
  const work = treeWork(git);
  return {
    ref,
    who: authorName(git) ?? UNKNOWN_PERSON,
    host,
    tree,
    ...(branch.ok && branch.value ? { branch: branch.value } : {}),
    ...(work.ok ? { work: work.value } : {}),
  };
}

// The folder name of the tree the command runs in, as claims and the board name it.
export function treeFolder(git: Git, projectDir: string): string {
  const top = git.out(["rev-parse", "--show-toplevel"]);
  return basename(top.ok ? top.value : projectDir);
}

// For a command that writes the record directly: its plan carries this session's stamp.
export function stampedBy(git: Git, env: Env | undefined, projectDir: string, now: Date): (plan: RecordPlan) => RecordPlan {
  return boardStamp(git, { env }, projectDir, now);
}

export function boardStamp(git: Git, deps: BoardBinding & { env?: Env }, projectDir: string, now: Date): (plan: RecordPlan) => RecordPlan {
  const { ref, problem } = boardWriter(deps);
  if (problem) return () => () => ({ refused: problem });
  if (!ref) return (plan) => plan;
  const facts = once(() => sessionFactsOf(git, ref, treeFolder(git, projectDir), hostname()));
  return (plan) => {
    const stamped = withStamp(plan, facts, now);
    if (!deps.boardSession) return stamped;
    return (view) => {
      const reason = boardRefusal(deps);
      return reason ? { refused: reason } : stamped(view);
    };
  };
}

export function once<T>(read: () => T): () => T {
  let value: { read: T } | undefined;
  return () => (value ??= { read: read() }).read;
}
