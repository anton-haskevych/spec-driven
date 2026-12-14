import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive, removeIfUnchanged } from "../../claims/atomic-file";
import { validClaimSha } from "../../claims/remote-documents";
import { claimRef } from "../../claims/remote-payload";
import { claimFile } from "../../claims/store";
import { isRecord } from "../../core/frontmatter";
import { stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import { systemRunner, type Runner } from "../../core/run";
import type { VerifyLease } from "../../workspaces/coordination";
import { archivedRelease, historyDirectory, readReceipt, releaseArchive } from "../native-claim-archive";
import { writerJobRefusal } from "../writer-state";
import { readEntry } from "./managed-entry-intent";
import type { NativeClaim, NativeClaimApproval } from "./native-claim";

type Mutation = Exclude<NativeClaim, { action: "preview" }>;
const changed = { ok: false, reason: "Cannot verify this native claim attempt. Preserve the reservation and reconcile ownership." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function receiptChecksum(scope: NativeClaimApproval, head: string, sha: string, mirror: string) {
  return digest([scope, head, sha, mirror]);
}

function receiptText(scope: NativeClaimApproval, head: string, sha: string, mirror: string) {
  return JSON.stringify({ schema: 1, sha, mirror, checksum: receiptChecksum(scope, head, sha, mirror) });
}

export function nativeClaimReceipt(scope: NativeClaimApproval, head: string, sha: string, bytes?: string) {
  return receiptText(scope, head, sha, digest(bytes ?? null));
}

export function completedTakeReceipt(scope: NativeClaimApproval, name: string, sha: string, checksum: string) {
  const { cwd, common, own, holder, originKey, revision, operation: { spec, phase, generation } } = scope;
  const completed = digest(["take", name, sha, checksum, cwd, common, own, holder, originKey, revision, spec, phase, generation]);
  return JSON.stringify({ schema: 2, sha, mirror: digest(null), checksum, completed });
}

function releasableReceipts(scope: NativeClaimApproval, name: string, saved: string, sha: string) {
  const { common } = scope;
  const dir = stateDirIn(common);
  const intents = join(dir, "handoff-intents");
  const entry = lstatSync(intents, { throwIfNoEntry: false });
  if (lstatSync(join(common, "spec-driven-pickup.json"), { throwIfNoEntry: false })
    || (entry && (!entry.isDirectory() || readdirSync(intents).length))
    || writerJobRefusal(dir, "rollback") || readReceipt(join(dir, name)) !== saved) return;
  const receipts = new Map<string, string>();
  for (const other of readdirSync(dir)) {
    if (/^(takeover-|release-|entry-)/.test(other)) return;
    if (other === name || !other.startsWith("native-claim-")) continue;
    if (!/^native-claim-[a-f0-9]{64}\.json$/.test(other)) return;
    const bytes = readReceipt(join(dir, other));
    const row = bytes && parseJson(bytes);
    if (!isRecord(row) || typeof row.sha !== "string" || !validClaimSha(row.sha)) return;
    if (row.sha !== sha) continue;
    if (receipts.size || typeof row.checksum !== "string" || !/^[a-f0-9]{64}$/.test(row.checksum)
      || bytes !== completedTakeReceipt(scope, other, sha, row.checksum)) return;
    receipts.set(other, bytes);
  }
  return receipts.set(name, saved);
}

function archiveReleasedClaim(scope: NativeClaimApproval, name: string, saved: string, clear: () => boolean) {
  const { common, operation } = scope;
  if (operation.action !== "release" || !operation.expected.remote) return false;
  const { sha } = operation.expected.remote;
  const receipts = releasableReceipts(scope, name, saved, sha);
  if (!receipts) return false;
  for (const [key, text] of receipts) {
    if (!clear() || !isDeepStrictEqual(receipts, releasableReceipts(scope, name, saved, sha))) return false;
    const active = stateDirIn(common, key);
    const history = historyDirectory(common);
    mkdirSync(history, { recursive: true });
    const archive = join(history, key);
    const evidence = key === name ? releaseArchive(scope, key, text) : text;
    if (readReceipt(archive) === undefined && !createExclusive(archive, evidence, crypto.randomUUID())) return false;
    if (readReceipt(archive) !== evidence || readReceipt(active) !== text || !removeIfUnchanged(active, text)) return false;
    receipts.delete(key);
  }
  return true;
}

function matchesReceipt(input: { action: Mutation["action"]; saved?: string; scope: NativeClaimApproval; head: string },
  sha: string, bytes: string | undefined, sealed: (sha: string) => string) {
  const { saved, action, scope, head } = input;
  if (!saved) return false;
  if (action === "take") return saved === nativeClaimReceipt(scope, head, sha) || saved === sealed(sha);
  if (bytes !== undefined) return saved === nativeClaimReceipt(scope, head, sha, bytes);
  const record = parseJson(saved);
  return isRecord(record) && typeof record.mirror === "string" && /^[a-f0-9]{64}$/.test(record.mirror)
    && saved === receiptText(scope, head, sha, record.mirror);
}

export function journal(scope: NativeClaimApproval, request: Mutation, head: string) {
  const { common, own, selectionId } = scope;
  const { action, spec, phase } = request;
  const name = "native-claim-" + digest([own, selectionId, action, spec, phase]) + ".json";
  const file = stateDirIn(common, name);
  const mirror = claimFile(stateDirIn(common, "claims"), spec, phase);
  const text = (sha: string, bytes?: string) => nativeClaimReceipt(scope, head, sha, bytes);
  const history = () => readReceipt(join(historyDirectory(common), name));
  const original = history();
  const archived = original !== undefined && action === "release" ? archivedRelease(scope, name, original) : original;
  let saved = readReceipt(file);
  if (archived !== undefined && (action === "take" || (saved !== undefined && saved !== archived))) throw Error(changed.reason);
  const sealed = (sha: string) => completedTakeReceipt(scope, name, sha, receiptChecksum(scope, head, sha, digest(null)));
  const current = () => readReceipt(file) === saved && history() === original;
  return {
    exists: saved !== undefined || archived !== undefined,
    archived: archived !== undefined,
    current,
    complete(verify: VerifyLease) {
      const row = saved && parseJson(saved);
      if (!saved || !isRecord(row) || typeof row.sha !== "string" || !validClaimSha(row.sha) || !verify().ok) return false;
      const next = sealed(row.sha);
      return saved === next || (saved === text(row.sha) && changeIfUnchanged(file, saved, next));
    },
    retire(clear: () => boolean) {
      return saved === undefined ? archived !== undefined && clear() : archiveReleasedClaim(scope, name, saved, clear);
    },
    matches(sha: string, bytes?: string) {
      return matchesReceipt({ action, saved: saved ?? archived, scope, head }, sha, bytes, sealed);
    },
    publish(verify: VerifyLease): Runner {
      return { run(argv, options) {
        if (argv[0] === "git" && argv[1] === "push") {
          const expected = request.action === "release" ? request.expected.remote?.sha : "";
          const sha = argv.at(-1)?.split(":")[0];
          const bytes = readEntry(mirror);
          if (saved !== undefined || sha === undefined || expected === undefined || argv.at(-1) !== sha + ":" + claimRef(spec, phase)
            || !argv.includes("--force-with-lease=" + claimRef(spec, phase) + ":" + expected)
            || (request.action === "take" ? !validClaimSha(sha) || bytes !== undefined
              : sha !== "" || !bytes || !isDeepStrictEqual(parseJson(bytes), request.expected.local?.record))
            || !verify().ok) throw Error(changed.reason);
          saved = text(sha || expected, bytes);
          if (!createExclusive(file, saved, crypto.randomUUID()) || !current()) throw Error(changed.reason);
        }
        return systemRunner.run(argv, options);
      } };
    },
  };
}
