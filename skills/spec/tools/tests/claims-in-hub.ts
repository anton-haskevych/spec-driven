import { hostname } from "node:os";
import type { Claim } from "../claims/claim";
import { takeHere } from "../claims/claim-store";
import { encodeRemotePayload, type RemotePayload } from "../claims/remote-payload";
import { gitRemotePort, type Lease } from "../claims/remote";
import { knownClaims } from "../claims/on-this-computer";
import type { Git } from "../core/git";
import { openHub, type Hub } from "../hub/open";
import { cloneHere } from "../workspaces/clone-hub";
import { pushTo } from "./fake-remote";
import { valueOf } from "./hub-fixture";

interface Where { host?: string; user?: string; sha?: string }

// A claim that this computer has, as after a take. `sha`: its commit on origin.
export function putClaim(hub: Hub, project: string, claim: Claim, { host = hostname(), user = "spec-tests", sha = "" }: Where = {}): void {
  const holder = { user, host };
  valueOf(takeHere(hub, project, { claim, holder, sha, body: encodeRemotePayload(claim, holder) }, () => true));
}

export function holdInHub(git: Git, claim: Claim, where: Where = {}): void {
  const { project } = valueOf(cloneHere(git)), hub = valueOf(openHub());
  try { putClaim(hub, project, claim, where); } finally { hub.close(); }
}

export const heldInHub = (git: Git) => valueOf(knownClaims(git));

export function forgetClaims(git: Git): void {
  const { project } = valueOf(cloneHere(git)), hub = valueOf(openHub());
  try {
    hub.db.run("PRAGMA query_only = OFF");
    hub.db.run("DELETE FROM claims WHERE project = ?", [project]);
    for (const table of ["claim_attempts", "unsent_claims", "closings"]) hub.db.run(`DELETE FROM ${table} WHERE project = ?`, [project]);
    // A round that failed isn't tried again for a minute.
    hub.db.run("UPDATE synced SET problem = NULL, problem_since = NULL, tried_at = NULL WHERE project = ?", [project]);
  } finally { hub.close(); }
}

// As a computer does that this hub knows nothing of.
export const pushClaim = (git: Git, payload: RemotePayload, lease: Lease) => pushTo(gitRemotePort(git)!, payload, lease);
