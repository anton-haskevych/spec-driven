import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createExclusive } from "../../../../claims/atomic-file";
import { fullCommit } from "../../../../core/commit";
import { isRecord } from "../../../../core/frontmatter";
import { stateDirIn } from "../../../../core/git";
import { parseJson } from "../../../../core/json";
import type { ReservedWorker } from "../../../../crew/reservations-document";
import { attributedStart, ownedDispatch } from "./worker-dispatch";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerObservation } from "../../../../crew/worker-observation";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

function seal(marker: string, result: unknown) {
  const evidence = ["", ".qualification", ".sent", ".worker"].map(ext => {
    const file = marker + ext;
    return [writerInstance(file), readEntry(file)];
  });
  const hash = Bun.CryptoHasher.hash("sha256", JSON.stringify([marker, evidence, result]), "hex");
  return JSON.stringify({ result, hash });
}

type Receipt = NonNullable<WorkerObservation["control"]>;

export function stageJoinedClose(marker: string, row: ReservedWorker, head: string, receipt?: Receipt) {
  if (row.state !== "archive-pending" || !receipt || !fullCommit(head) || receipt.outcome !== "acknowledged"
    || receipt.action !== "archive" || receipt.id !== row.pending.id || !sameWorker(row.handle, receipt.handle)
    || !ownedDispatch(marker, row.handle)) return false;
  const text = seal(marker, { head, receipt });
  return createExclusive(marker + ".archived", text, crypto.randomUUID()) && readEntry(marker + ".archived") === text;
}

export function recordJoinedClose(marker: string, handle: WorkerHandle, head: string, receipt: WorkerObservation["control"]) {
  if (!fullCommit(head) || !receipt || receipt.outcome !== "acknowledged" || receipt.action !== "archive"
    || !sameWorker(handle, receipt.handle)) return false;
  const text = seal(marker, { head, receipt });
  return readEntry(marker + ".archived") === text && finalize(marker, text);
}

function finalize(marker: string, text: string) {
  if (readEntry(marker + ".closed") === undefined && !createExclusive(marker + ".closed", text, crypto.randomUUID())) return false;
  return readEntry(marker + ".closed") === text;
}

export function reconcileArchived(common: string, generation: string, markerFor: (attempt: string) => string) {
  const dir = stateDirIn(common);
  for (const file of readdirSync(dir)) {
    if (!/^crew-confirm-[a-f0-9]{64}\.json\.archived$/.test(file)) continue;
    const marker = join(dir, file.slice(0, -9));
    const text = readEntry(marker + ".archived");
    const saved = readEntry(marker + ".closed");
    if (saved && saved === text) continue;
    const row = text && parseJson(text);
    const attempt = parseJson(readEntry(marker) ?? "");
    if (saved || !isRecord(row) || !isRecord(row.result) || text !== seal(marker, row.result)
      || !isRecord(attempt) || typeof attempt.dispatch !== "string" || markerFor(attempt.dispatch) !== marker) return false;
    const { receipt, head } = row.result;
    if (!isRecord(receipt) || !isRecord(receipt.handle) || !isRecord(receipt.handle.reservation)
      || receipt.handle.reservation.generation !== generation || receipt.handle.reservation.repository !== common
      || receipt.action !== "archive" || receipt.outcome !== "acknowledged" || typeof head !== "string"
      || !fullCommit(head) || !text || !finalize(marker, text)) return false;
  }
  return true;
}

// The reservation store removes its last row. After a crash in the gap
// between removal and this receipt, preserve the dispatch for reconciliation.
export function priorDispatchesClosed(common: string, active: readonly ReservedWorker[] = []) {
  try {
    const dir = stateDirIn(common);
    const markers = new Set<string>();
    for (const name of readdirSync(dir)) {
      if (!name.startsWith("crew-confirm-")) continue;
      const match = /^(crew-confirm-[a-f0-9]{64}\.json)\.(sent|worker|ambiguous|qualification|archived|closed)$/.exec(name);
      if (match?.[1]) markers.add(join(dir, match[1]));
    }
    const unmatched = new Set(active);
    for (const marker of markers) {
      if (readEntry(marker + ".ambiguous") !== undefined) return false;
      const text = readEntry(marker + ".closed");
      if (text === undefined) {
        const matches = active.filter(w => w.state === "owned" && attributedStart(marker, w.handle));
        if (matches.length !== 1 || !unmatched.delete(matches[0]!)) return false;
        continue;
      }
      const row = parseJson(text);
      if (!isRecord(row) || !isRecord(row.result)
        || text !== seal(marker, row.result)) return false;
    }
    return unmatched.size === 0;
  } catch { return false; }
}
