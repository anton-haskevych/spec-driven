import type { ReleaseRequest } from "../../plan/docs/release-doc";

// "unread": origin didn't answer, on a spec that may have a release.
export type ReleaseReading = ReleaseRequest | undefined | "unread";

export interface Held {
  reason: string;
  // Nobody knows. Trying again can settle it.
  unread?: true;
}

export type Answer = "yes" | Held;

export interface Start {
  phase: string;
  // It ships through the shared branch.
  integrating: boolean;
  claim: "new" | "own" | "take-over";
  // The sitter is the worker of the release's PR.
  who: "sitter" | "other";
}

const UNREAD: Held = { reason: "can't read from origin whether a release is wanted. Try again when origin answers", unread: true };

export function mayStart(release: ReleaseReading, { phase, integrating, claim, who }: Start): Answer {
  if (!release || !integrating || who === "sitter") return "yes";
  if (release === "unread") return UNREAD;
  if (!release.sealed && (claim !== "new" || release.finish.includes(phase))) return "yes";
  return { reason: `it waits for ${named(release)}. It starts after the merge` };
}

export interface Push {
  branch: string;
  who: Start["who"];
}

// Before the seal every handoff may push.
export function mayPush(release: ReleaseReading, { branch, who }: Push): Answer {
  if (!release || who === "sitter") return "yes";
  if (release === "unread") return UNREAD;
  if (release.sealed?.branch !== branch) return "yes";
  return { reason: `${branch} is closed for ${named(release)}. Only that PR's own worker pushes to it` };
}

function named({ askedBy, askedAt, sealed, pr }: ReleaseRequest): string {
  const ids = sealed?.phases.map(({ id }) => id) ?? [];
  const phases = ids.length === 0 ? "" : ` (phase${ids.length > 1 ? "s" : ""} ${ids.join(", ")})`;
  return `${pr ? `PR #${pr}` : "the release"}${phases}, asked for by ${askedBy} at ${askedAt}`;
}
