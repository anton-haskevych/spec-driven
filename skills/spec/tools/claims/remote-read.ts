import type { Result } from "../core/result";
import { decodeRemoteClaimDocument, type RemoteClaimDocument, type RemoteLegacySource } from "./remote-documents";
import { CLAIM_REFS, claimRef } from "./remote-payload";

export interface RemoteClaimReadRequest {
  projectDir: string;
  remote: "origin";
  refs: typeof CLAIM_REFS;
}

export interface RemoteClaimListing {
  remote: string;
  listing: string;
}

export interface RemoteClaimReadDeps {
  legacySource: RemoteLegacySource;
  read(request: RemoteClaimReadRequest): Promise<Result<RemoteClaimListing>>;
}

export async function readRemoteClaimDocuments(projectDir: string, deps: RemoteClaimReadDeps): Promise<Result<readonly RemoteClaimDocument[]>> {
  try {
    const read = await deps.read({ projectDir, remote: "origin", refs: CLAIM_REFS });
    return read.ok ? decodeOriginClaimListing(read.value, deps.legacySource) : read;
  } catch (error) {
    return { ok: false, reason: `remote claim read failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function decodeOriginClaimListing(evidence: RemoteClaimListing, legacySource: RemoteLegacySource): Result<readonly RemoteClaimDocument[]> {
  if (evidence.remote !== "origin") return { ok: false, reason: "remote claim evidence must come from origin" };
  if (!evidence.listing.trim()) return { ok: true, value: [] };
  const fields = evidence.listing.split("\0");
  if (fields.pop()?.trim() !== "" || fields.length % 3 !== 0)
    return { ok: false, reason: "incomplete origin claim ref listing" };
  const documents: RemoteClaimDocument[] = [];
  const targets = new Set<string>();
  for (let index = 0; index < fields.length; index += 3) {
    const ref = fields[index]?.replace(/^\n/, "");
    const sha = fields[index + 1] ?? "";
    const decoded = decodeRemoteClaimDocument(fields[index + 2] ?? "", sha, legacySource);
    if (!decoded.ok) return { ok: false, reason: `remote claim ${sha || "(missing SHA)"}: ${decoded.reason}` };
    const { spec, phase } = decoded.value.document.claim;
    if (spec.includes("/") || phase.includes("/") || ref !== claimRef(spec, phase))
      return { ok: false, reason: `origin claim ref ${ref || "(missing ref)"} does not match stored target` };
    if (targets.has(ref)) return { ok: false, reason: `duplicate remote claim target: ${spec} phase ${phase}` };
    targets.add(ref);
    documents.push(decoded.value);
  }
  return { ok: true, value: documents };
}

export { readOriginClaims } from "./origin-claims";
