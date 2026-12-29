import { hostname } from "node:os";
import { withLeftWork } from "../claims/left-behind";
import { claimRequest } from "../claims/request";
import { describeLeft } from "../claims/release-rules";
import { claimStatus, holderName } from "../claims/rules";
import type { PhasePlaces } from "../claims/phase-places";
import { loadClaimWorld, type ClaimWorld } from "../claims/world";
import type { Seamed } from "../core/git-seams";
import { openHub } from "../hub/open";
import { ownSessionId } from "../sessions/own";
import type { BoardDeps } from "./board";
import type { CrewsAtHand } from "./crew/open-crews";
import { placesInHub } from "./crew/phase-places";
import { executionDeps } from "./crew/runtime";
import { releaseCommand } from "./release-claim";
import { takeCommand } from "./take-claim";

export const CLAIM_USAGE = "claim take <spec> <phase> [--continue | --take-over] | claim release <spec> [<phase>] | claim list";

export interface ClaimDeps extends BoardDeps, Seamed {
  host: string;
  // Without them only the claims themselves count.
  places?: PhasePlaces;
  assigned?: Pick<import("../crew/assignment").Assignment, "branch" | "head" | "person" | "progress" | "hasClaimed">;
  // For a release that waits for nothing. `head`: a commit that goes to origin before the claim does.
  later?: { head?: string; saves?: string[] };
}

export function systemClaimDeps(root: string, { crews, deps = executionDeps() }: CrewsAtHand = {}): ClaimDeps {
  const { runner, asyncRunner, claudeHome, env, now } = deps;
  return { runner, asyncRunner, claudeHome, env, now: now(), host: hostname(), ...(crews && { places: placesInHub(crews, root, deps) }) };
}

export async function claimCommand(projectDir: string, args: readonly string[], deps: ClaimDeps = systemClaimDeps(projectDir)): Promise<string> {
  const request = claimRequest(args);
  if (!request) return `usage: ${CLAIM_USAGE}`;
  const { action, spec, phase, word } = request;
  const refused = action === "take" ? "claim refused: " : "claim: ";
  const hub = openHub();
  if (!hub.ok) return refused + hub.reason;
  try {
    const loaded = await loadClaimWorld(projectDir, hub.value, deps, { action, spec });
    if (!loaded.ok) return refused + loaded.reason;
    const world = loaded.value;
    if (!spec) return listClaims(world, deps);
    const session = ownSessionId(deps.env);
    return action === "take" && phase ? await takeCommand(projectDir, world, { spec, phase, session, ...(word && { word }) }, deps)
      : await releaseCommand(world, { spec, phase, session }, deps);
  } finally {
    hub.value.close();
  }
}

function listClaims({ previous, context }: ClaimWorld, { runner }: Pick<ClaimDeps, "runner">): string {
  const held = withLeftWork(previous.map((claim) => ({ claim, status: claimStatus(claim, context) })), runner);
  const lines = held.map(({ claim, status, left }) => {
    const work = left && describeLeft(left);
    return `${claim.spec}#${claim.phase}  ${work ? `stopped, with ${work}` : status}  ${holderName(claim)}  ${claim.workspace}`;
  });
  return lines.length > 0 ? lines.join("\n") : "claim: no claims";
}
