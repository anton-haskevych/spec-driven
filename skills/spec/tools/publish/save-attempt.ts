import type { CapturedDocs } from "./scoped-docs";
import type { Receipt } from "./doc-receipts";
import type { Git } from "../core/git";
import { waitForMainFolder } from "../workspaces/main-folder-turn";
import { begin, isMine, leave, note, OCCUPIED } from "./publications";
import { waitForDestination, type DestinationTurn } from "./destination-turn";
import type { Published } from "./publish";
import type { Pushed, PushGate } from "./push";
import type { PushWatch } from "./push-watch";
import { checkDestination, checkScope, commitAt, publicationScope, requireValue, type SaveScope } from "./save-scope";

export type Step = "branch" | "snapshot" | "final" | "resolution" | "catch-up";
export interface Proposal {
  step: Step;
  branch: string;
  expected: string;
  commit: string;
  paths: string[];
  documents?: CapturedDocs;
}

export interface Progress {
  ownerKey?: string;
  source: string;
  pending?: Proposal;
  accepted?: Step;
  receipt?: Receipt;
  first?: Pushed;
  snapshot?: Omit<Extract<Published, { kind: "published" }>, "snapshotMerged">;
  merge?: string;
  resolution?: string;
  warnings: string[];
}

export interface Save {
  turn?: DestinationTurn;
  git: Git;
  scope: SaveScope;
  state: Progress;
  watch?: PushWatch;
  gate: PushGate;
  // Another command's progress says nothing about how far this one is.
  isForeign: boolean;
  // Nothing of it is on its way any more, so it begins again with what is here now.
  restart(): void;
  check(head?: string): void;
  record(): void;
  // Nothing is unfinished any more.
  finish(): void;
  // The next command may go on, also with what is unfinished.
  close(): void;
}

export function openSave(git: Git, main: string, command: string, gate: PushGate, spec?: string, { adopts = false, capture }: { adopts?: boolean; capture?: CapturedDocs } = {}): Save {
  const scope = capture && command === "publish-docs" ? capture.scope : publicationScope(git, main, command, spec);
  const detached = command === "publish-docs" && capture?.requestId;
  const publishing = { commonDir: scope.common, branch: scope.branch, key: detached || scope.key };
  const check = (head?: string) => detached ? checkDestination(git, scope) : checkScope(git, scope, head);
  const fresh = (): Progress => ({ source: capture?.source ?? commitAt(git), warnings: [] });
  let turn = scope.branch === main || command === "resolve-docs" || command === "lane-docs" ? waitForDestination(git, main) : undefined;
  let folder: (() => void) | undefined;
  let begun = false;
  try {
    if (!capture && scope.branch === main) folder = requireValue(waitForMainFolder(scope.common));
    if (turn) check();
    const { prior, isForeign } = requireValue(begin(publishing, { adopts }));
    begun = true;
    const state = prior ?? fresh();
    if (state.pending?.branch === main) turn ??= waitForDestination(git, main);
    const evidence = () => ({ ...publishing, lease: save.turn?.lease });
    const save: Save = {
      git, scope, gate, isForeign, state, turn,
      restart() {
        save.state = { ...fresh(), warnings: save.state.warnings };
        save.isForeign = false;
        save.record();
      },
      check(head) {
        check(head);
        if (!isMine(publishing)) throw Error(OCCUPIED);
      },
      record: () => requireValue(note(evidence(), save.state)),
      finish: () => requireValue(note(evidence(), undefined)),
      close() {
        leave(publishing);
        folder?.();
        save.turn?.release();
      },
    };
    return save;
  } catch (error) {
    if (begun) leave(publishing);
    folder?.();
    turn?.release();
    throw error;
  }
}

export function releaseSnapshotTurn(save: Save) {
  if (save.scope.branch === save.scope.main) return;
  save.turn?.release();
  delete save.turn;
}
