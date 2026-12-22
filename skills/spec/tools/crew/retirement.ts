import { storedGrant, writeGrant } from "./run-authority";
import type { PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { sectionLines, withSection, withoutSection } from "../core/markdown-sections";
import { parseLaunchTitle } from "../launch/title";
import { receiptId, workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import type { UnlandedPhase } from "./landed-work";
import { parseRunFile, withLaunched, withLog, type LaunchedEntry } from "./run-state";

const CLOSING = "Closing worker";
const AGAIN = "Continue phase";
const DELIVERY = "Pending final PR";

export function continuations(text: string) {
  return sectionLines(text, AGAIN).flatMap(line => {
    const title = parseLaunchTitle(line);
    return title?.sub === "execute" && title.phase ? [{ spec: title.spec, phase: title.phase }] : [];
  });
}

export function consumePickup(text: string, entries: readonly LaunchedEntry[]) {
  const next = consumeContinuation(text, entries);
  const saved = sectionLines(next, "Stood down");
  if (!saved.length) return next;
  const titles = entries.map(e => parseLaunchTitle(e.title));
  const kept = saved.filter(line => !titles.some(t => t?.sub === "execute" && t.phase &&
    line.startsWith("- " + t.spec + " " + t.phase + " · tree ")));
  return kept.length === saved.length ? next : withSection(next, "Stood down", kept);
}

export function consumeContinuation(text: string, entries: readonly Pick<LaunchedEntry, "title">[]) {
  const rows = sectionLines(text, AGAIN);
  const kept = rows.filter(line => !entries.some(entry => entry.title === line));
  if (rows.length === kept.length) return text;
  return kept.length ? withSection(text, AGAIN, kept) : withoutSection(text, AGAIN);
}

// A done phase stays offered until its work landed, so that someone merges it back.
export function dropFinished(text: string, plans: PlanSource | undefined, unlanded: readonly UnlandedPhase[]) {
  const source = plans?.published ?? plans;
  if (source?.record.kind !== "read" || !source.record.live) return text;
  const obsolete = continuations(text).filter(({ spec, phase }) => {
    if (unlanded.some(work => work.spec === spec && work.phase === phase)) return false;
    const current = source.joined(spec)?.phases.find(p => p.id === phase);
    return current && (current.retired || phaseDocDone(current));
  });
  return consumeContinuation(text, obsolete.map(({ spec, phase }) => ({ title: workerTitle({ kind: "execute", spec, id: phase }) })));
}

export interface Retirement {
  publication?: import("./close-out").Publication;
  entry: LaunchedEntry;
  log: string;
  repeat: boolean;
  delivery?: "pending" | "delivered";
}

export function finishRetirement(text: string, outcome: Retirement) {
  const { entry, log, repeat, delivery } = outcome;
  const run = parseRunFile(text);
  let next = withLog(withLaunched(withoutSection(text, CLOSING), run.launched.filter(e => e.id !== entry.id)), [log]);
  if (repeat) next = withSection(next, AGAIN, [...new Set([...sectionLines(next, AGAIN), entry.title])]);
  if (delivery === "pending" && run.spec) next = withSection(next, DELIVERY, [run.spec]);
  if (delivery === "delivered") next = withoutSection(next, DELIVERY);
  const grant = storedGrant(next);
  if (grant?.stage === "watch" && grant.job === entry.id)
    return writeGrant(next, { ...grant, stage: outcome.publication && !repeat ? "ready" : "held" });
  if (grant?.stage === "attempt") {
    const { attempt, ...prior } = grant;
    return writeGrant(next, { ...prior, stage: "spent" });
  }
  return next;
}

function fingerprint(worker: ReservedWorker) {
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(worker), "hex");
}

// The journal of a close. The row stays until the reservation is gone.
export function beginRetirement(text: string, worker: ReservedWorker, outcome: Retirement) {
  const { generation, launchKey } = reservationOf(worker);
  return withSection(text, CLOSING, [JSON.stringify({ generation, launchKey, receipt: fingerprint(worker), ...outcome })]);
}

// A close that stopped halfway. Matched by launch, because another run may have started the same phase again.
// While its reservation is still there nothing was removed, so the close starts over. Otherwise only the run file is left to finish.
export function interruptedRetirement(text: string, workers: readonly ReservedWorker[]): string {
  const lines = sectionLines(text, CLOSING);
  if (!lines.length) return text;
  const row = parseJson(lines[0]!);
  const withdrawn = withoutSection(text, CLOSING);
  if (lines.length !== 1 || !isRecord(row) || typeof row.launchKey !== "string" || typeof row.log !== "string"
    || typeof row.repeat !== "boolean" || !isRecord(row.entry)) return withdrawn;
  const { id, title, at } = row.entry;
  if (typeof id !== "string" || typeof title !== "string" || typeof at !== "string"
    || workers.some(w => reservationOf(w).launchKey === row.launchKey || receiptId(w) === id)) return withdrawn;
  const delivery = row.delivery === "pending" || row.delivery === "delivered" ? row.delivery : undefined;
  const publication = isRecord(row.publication) && typeof row.publication.head === "string" ? { head: row.publication.head } : undefined;
  return finishRetirement(text, { entry: { id, title, at }, publication, repeat: row.repeat, log: row.log, delivery });
}
