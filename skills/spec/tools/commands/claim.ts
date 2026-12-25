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

// What a person said. An older hand-off still passes the first one to `release`, where it means nothing.
const WORDS: Record<string, "continue" | "take it over"> = { "--continue": "continue", "--take-over": "take it over" };

export const CLAIM_USAGE = "claim take <spec> <phase> [--continue | --take-over] | claim release <spec> [<phase>] | claim list";

export interface ClaimDeps extends BoardDeps, Seamed {
  host: string;
  // Without them only the claims themselves count.
  places?: PhasePlaces;
  assigned?: boolean;
  // For a release that waits for nothing. `head`: a commit that goes to origin before the claim does.
  later?: { head?: string };
}

export function systemClaimDeps(root: string, { crews, deps = executionDeps() }: CrewsAtHand = {}): ClaimDeps {
  const { runner, asyncRunner, claudeHome, env, now } = deps;
  return { runner, asyncRunner, claudeHome, env, now: now(), host: hostname(), ...(crews && { places: placesInHub(crews, root, deps) }) };
}

export async function claimCommand(projectDir: string, args: readonly string[], deps: ClaimDeps = systemClaimDeps(projectDir)): Promise<string> {
  const said = args.flatMap((arg) => WORDS[arg] ?? []), word = said.find((each) => each === "take it over") ?? said[0];
  const [action, spec, phase, ...extra] = args.filter((arg) => !WORDS[arg]);
  const list = action === "list" && !spec;
  const valid = spec && !extra.length && ((action === "take" && phase) || (action === "release" && word !== "take it over"));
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
