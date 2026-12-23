import { gitAt } from "../core/git";
import type { PhaseDeps } from "../plan/phase-writer";
import { readRelease } from "../plan/release-request";
import { leadsTo } from "./rules/release-step";

// Why this PR may not be merged as it is now. A release ships what was checked, and its worker's own fixes.
export function unsealedMerge(projectDir: string, spec: string, { branch, number, head }: { branch: string; number: number; head: string }, deps: PhaseDeps): string | undefined {
  const { release, plan } = readRelease(projectDir, gitAt(projectDir, deps.runner), deps, spec);
  if (release === "unread") return "origin didn't say what the release checked. Try again when it answers";
  const cut = plan?.spec.specBranch;
  if (!release?.sealed || release.sealed.branch !== branch) return undefined;
  if (leadsTo(release.sealed, { pushes: cut?.pushes ?? [], attributed: cut?.attributed ?? [] }, head)) return undefined;
  return `PR #${number} is at ${head.slice(0, 7)}, and nobody recorded who moved it there from what the release checked. End here. The overseer's next crew tick says what to do`;
}
