import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { createExclusive, readIfPresent, removeIfUnchanged } from "./atomic-file";
import type { Reservation } from "./managed-owner";
import { validClaimSha } from "./remote-documents";
import { claimFile, claimsDir } from "./store";

const changed = { ok: false, reason: "interrupted takeover evidence changed; preserve the local mirror" } as const;

function receiptPath(file: string, sha: string) {
  return join(dirname(dirname(file)), "takeover-" + sha + ".json");
}

// Hash the original mirror verbatim so private extensions and prior origin identity stay pinned.
function receiptText(sha: string, bytes: string, head: string) {
  const checksum = createHash("sha256").update(JSON.stringify([bytes, head, sha])).digest("hex");
  return JSON.stringify({ schemaVersion: 1, checksum });
}

export function saveTakeover(file: string, sha: string, bytes: string, head: string): Result<true> {
  const saved = createExclusive(receiptPath(file, sha), receiptText(sha, bytes, head), crypto.randomUUID());
  return saved ? { ok: true, value: true } : changed;
}

export function retireTakeover(file: string, sha: string, bytes: string, head: string) {
  const path = receiptPath(file, sha);
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) removeIfUnchanged(path, receiptText(sha, bytes, head));
}

export function pendingTakeover(git: Git, { local, remote }: Reservation, head: string): Result<boolean> {
  const none = { ok: true, value: false } as const;
  if (!remote || local?.record.originClaimSha === remote.sha) return none;
  if (!validClaimSha(remote.sha)) return changed;
  const dir = claimsDir(git);
  if (!dir.ok) return dir;
  const { spec, phase } = remote.document.claim;
  const file = claimFile(dir.value, spec, phase);
  const path = receiptPath(file, remote.sha);
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return none;
  if (!entry.isFile() || !local || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) return changed;
  const bytes = readIfPresent(file);
  if (!bytes || !isDeepStrictEqual(parseJson(bytes), local.record) || readIfPresent(path) !== receiptText(remote.sha, bytes, head)) {
    return changed;
  }
  return { ok: true, value: true };
}
