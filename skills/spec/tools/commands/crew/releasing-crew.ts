import type { RunFileStore } from "../../crew/deps";
import { sentForIn, type SentFor } from "../../crew/review-launches";
import { parseRunFile } from "../../crew/run-state";

// What the steps of a release need to know of the crew that takes them, as it is at one moment.
export interface ReleasingCrew {
  runner: string;
  sentFor: SentFor;
  // Asked again right before a push.
  isOurs(): boolean;
}

export function releasingIn(store: RunFileStore): ReleasingCrew {
  const text = store.read() ?? "";
  return { runner: parseRunFile(text).runner ?? "", sentFor: sentForIn(text), isOurs: () => store.read() === text };
}
