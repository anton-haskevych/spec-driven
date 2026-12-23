import { isRecord, stringField } from "../core/frontmatter";
import { claimFromRecord, type Claim } from "./claim";
import type { Holder } from "./holder";

export { type PushOutcome } from "../core/remote-push";

export interface RemotePayload {
  claim: Claim;
  holder: Holder;
}

// `sha`: the commit its ref points to.
export interface RemoteClaim extends RemotePayload {
  sha: string;
}

export const CLAIM_REFS = "refs/spec-claims";

export function claimRef(spec: string, phase: string): string {
  return `${CLAIM_REFS}/${spec}/${phase}`;
}

export function encodeRemotePayload(claim: Claim, holder: Holder): string {
  return JSON.stringify({ ...claim, holder });
}

export function readPayload(data: unknown): RemotePayload | undefined {
  const claim = claimFromRecord(data);
  const holder = isRecord(data) && isRecord(data.holder) ? holderFromRecord(data.holder) : undefined;
  return claim && holder && { claim, holder };
}

export function holderFromRecord(data: Record<string, unknown>): Holder | undefined {
  const user = stringField(data, "user");
  const host = stringField(data, "host");
  return user && host ? { user, host } : undefined;
}
