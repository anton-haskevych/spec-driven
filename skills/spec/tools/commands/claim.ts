import { hostname } from "node:os";
import { withLeftWork } from "../claims/left-behind";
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

const TAKE_OVER_FLAG = "--take-over";
// A crew goes on with an unfinished phase anyway. An older hand-off still asks for it.
const CONTINUE_FLAG = "--continue";

export const CLAIM_USAGE = "claim take <spec> <phase> [--take-over] | claim release <spec> [<phase>] | claim list";

export interface ClaimDeps extends BoardDeps, Seamed {
  host: string;
  // Without them only the claims themselves count.
  places?: PhasePlaces;
  assigned?: boolean;
}

export function systemClaimDeps(root: string, { crews, deps = executionDeps() }: CrewsAtHand = {}): ClaimDeps {
  const { runner, asyncRunner, claudeHome, env, now } = deps;
  return { runner, asyncRunner, claudeHome, env, now: now(), host: hostname(), ...(crews && { places: placesInHub(crews, root, deps) }) };
}

export async function claimCommand(projectDir: string, args: readonly string[], deps: ClaimDeps = systemClaimDeps(projectDir)): Promise<string> {
  const takeOver = args.includes(TAKE_OVER_FLAG);
  const [action, spec, phase, ...extra] = args.filter((arg) => arg !== TAKE_OVER_FLAG && arg !== CONTINUE_FLAG);
  const list = action === "list" && !spec;
  const valid = spec && !extra.length && ((action === "take" && phase) || (action === "release" && !takeOver));
  if (!action || (!list && !valid)) return `usage: ${CLAIM_USAGE}`;
  const refused = action === "take" ? "claim refused: " : "claim: ";
  const hub = openHub();
  if (!hub.ok) return refused + hub.reason;
  try {
    const loaded = await loadClaimWorld(projectDir, hub.value, deps, { action, spec });
    if (!loaded.ok) return refused + loaded.reason;
    const world = loaded.value;
    if (!spec) return listClaims(world, deps);
    const session = ownSessionId(deps.env);
    return action === "take" && phase ? await takeCommand(projectDir, world, { spec, phase, session, takeOver }, deps)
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
