import type { RecordPort } from "../../record/ref";
import { lstatSync, readdirSync } from "node:fs";
import { originClaimListing } from "../../claims/origin-claims";
import { readClaimDocuments } from "../../claims/read-documents";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { decodeOriginClaimListing } from "../../claims/remote-read";
import { claimsDir } from "../../claims/store";
import { outboxDir } from "../../record/outbox";
import type { Result } from "../../core/result";
import { CLAUDE_CODE_SOURCE } from "../../sessions/session-doc";
import { sameSession } from "../identity";
import type { BoardBinding } from "./board-invocation";

const blocked = { ok: false, reason: "Keep the session open. Verify the completed board operation, stamp, claims and pending writes." } as const;
const ok = { ok: true, value: true } as const;
export function noOutstandingWrites<T extends Pick<BoardBinding, "git" | "common"> & {
  input: Pick<BoardBinding["input"], "expectedOwn">;
}>(bound: T): Result<true> {
  const { git, input: { expectedOwn: own }, common } = bound;
  const dir = claimsDir(git);
  if (!dir.ok) return blocked;
  const folder = lstatSync(dir.value, { throwIfNoEntry: false });
  if (folder && (!folder.isDirectory() || readdirSync(dir.value, { withFileTypes: true })
    .some(f => f.name.endsWith(".json") && !f.isFile()))) return blocked;
  const local = readClaimDocuments(dir.value, CLAUDE_CODE_SOURCE);
  if (!local.ok || local.value.some(({ claim }) => sameSession(claim.ref, own))) return blocked;
  const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  if (!listing.ok) return blocked;
  const remote = decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE);
  if (!remote.ok || remote.value.some(({ document: { claim } }) => sameSession(claim.ref, own))) return blocked;
  const outbox = outboxDir(common);
  const state = lstatSync(outbox, { throwIfNoEntry: false });
  return state && (!state.isDirectory() || readdirSync(outbox).length) ? blocked : ok;
}

// A dropped acknowledgment is conclusive only when the exact deletion commit is now the tip.
export function observedEnd(port: RecordPort): RecordPort {
  return {
    ...port,
    push(commit, lease) {
      const sent = port.push(commit, lease);
      if (sent.kind !== "offline") return sent;
      const live = port.fetchTip();
      return live.kind === "at" && live.sha === commit ? { kind: "pushed" } : sent;
    },
  };
}
