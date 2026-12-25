import type { CloseFacts, PrFact, RemoteFacts, WorkedPhase } from "../close/facts";

export const ok = <T>(value: T) => ({ ok: true as const, value });
export const failed = (reason: string) => ({ ok: false as const, reason });
export const worked = (extra: Partial<WorkedPhase> = {}): WorkedPhase => ({ id: "4", isHeld: true, isPr: false, isDone: false, tasks: { done: 2, total: 5 }, hasNote: true, ...extra });

export const OPEN_PR: PrFact = { kind: "found", branch: "feat/x-pr-a", number: 12, state: "open", base: "main", codeAfterMerge: ok(false) };

// A branch with everything sent and an open PR. The first argument is about this folder, the second about the remote.
export function onBranch(here: Partial<CloseFacts> = {}, there: Partial<RemoteFacts> = {}): CloseFacts {
  return {
    spec: "x",
    specDir: "docs/specs/x/",
    also: [],
    branch: "feat/x-pr-a",
    defaultBranch: "main",
    place: "branch",
    docs: "main",
    uncommitted: ok([]),
    unfinishedSave: ok(false),
    remote: { kind: "read", readAt: Date.now(), board: ok(undefined), unpushed: ok({ commits: 0, code: [] }), pendingDocs: ok([]), pr: OPEN_PR, worked: ok([worked()]), elsewhere: [], doctor: [], isFolderDone: false, isJoined: true, ...there },
    ...here,
  };
}
