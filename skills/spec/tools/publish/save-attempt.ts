import type { Git } from "../core/git";
import { waitForMainFolder } from "../workspaces/main-folder-turn";
import { begin, isMine, leave, note, OCCUPIED } from "./publications";
import type { Published } from "./publish";
import type { Pushed, PushGate } from "./push";
import type { PushWatch } from "./push-watch";
import { checkScope, commitAt, publicationScope, requireValue, type SaveScope } from "./save-scope";

export type Step = "branch" | "snapshot" | "final" | "resolution" | "catch-up";
export interface Proposal {
  step: Step;
  branch: string;
  expected: string;
  commit: string;
  paths: string[];
}

export interface Progress {
  source: string;
  pending?: Proposal;
  accepted?: Step;
  first?: Pushed;
  snapshot?: Omit<Extract<Published, { kind: "published" }>, "snapshotMerged">;
  merge?: string;
  resolution?: string;
  warnings: string[];
}

export interface Save {
  git: Git;
  scope: SaveScope;
  state: Progress;
  watch?: PushWatch;
  gate: PushGate;
  check(head?: string): void;
  record(): void;
  // Nothing is unfinished any more.
  finish(): void;
  // The next command may go on, also with what is unfinished.
  close(): void;
}

export function openSave(git: Git, main: string, command: string, gate: PushGate, spec?: string): Save {
  const scope = publicationScope(git, main, command, spec);
  const publishing = { commonDir: scope.common, branch: scope.branch, key: scope.key };
  // A round could move the folder between two steps otherwise.
  const folder = scope.branch === main ? requireValue(waitForMainFolder(scope.common)) : undefined;
  const begun = begin(publishing);
  if (!begun.ok) {
    folder?.();
    throw Error(begun.reason);
  }
  const state: Progress = begun.value ?? { source: commitAt(git), warnings: [] };
  return {
    git, scope, state, gate,
    check(head) {
      checkScope(git, scope, head);
      if (!isMine(publishing)) throw Error(OCCUPIED);
    },
    record: () => requireValue(note(publishing, state)),
    finish: () => requireValue(note(publishing, undefined)),
    close() {
      leave(publishing);
      folder?.();
    },
  };
}
