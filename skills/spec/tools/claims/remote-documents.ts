import { isRecord } from "../core/frontmatter";
import type { Result } from "../core/result";
import { parseJson } from "../core/json";
import type { ClaudeSource } from "../runtime/sessions";
import { decodeClaimRecord, type ClaimDocument } from "./document";
import { holderFromRecord } from "./remote-payload";
import type { Holder } from "./holder";

export interface RemoteClaimDocument {
  document: ClaimDocument;
  holder: Holder;
  sha: string;
}

export type RemoteLegacySource = (holder: Holder) => ClaudeSource | undefined;

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function validClaimSha(sha: string): boolean {
  return OBJECT_ID.test(sha) && !/^0+$/.test(sha);
}

export function decodeRemoteClaimDocument(text: string, sha: string, legacySource?: RemoteLegacySource): Result<RemoteClaimDocument> {
  if (!validClaimSha(sha)) return { ok: false, reason: "invalid remote claim SHA" };
  const record = parseJson(text);
  const raw = isRecord(record) && isRecord(record.holder) ? record.holder : undefined;
  const holder = raw && holderFromRecord(raw);
  if (!holder || holder.host !== raw.host || holder.user !== raw.user || /[\r\n\0]/.test(holder.host + holder.user))
    return { ok: false, reason: "remote claim requires a valid holder" };
  const legacy = isRecord(record) && !Object.hasOwn(record, "schemaVersion") ? legacySource?.(holder) : undefined;
  const decoded = decodeClaimRecord(record, legacy);
  return decoded.ok ? { ok: true, value: { document: decoded.value, holder, sha } } : decoded;
}
