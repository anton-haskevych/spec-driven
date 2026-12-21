import { storedGrant, writeGrant } from "./run-authority";
import type { PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { sectionLines, withSection, withoutSection } from "../core/markdown-sections";
import { parseLaunchTitle } from "../launch/title";
import { readReservations } from "./machine-participants";
import { receiptId, workerTitle } from "./ordinary-capacity";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import { parseRunFile, withLaunched, withLog, type LaunchedEntry } from "./run-state";
import type { WorkerRun } from "./worker-authority";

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

export function dropFinished(text: string, plans?: PlanSource) {
  const source = plans?.published ?? plans;
  if (source?.record.kind !== "read" || !source.record.live) return text;
  const obsolete = continuations(text).filter(({ spec, phase }) => {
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

// Keep Launched in place across the reservation CAS. It still excludes the target during the gap.
export function beginRetirement(text: string, worker: ReservedWorker, outcome: Retirement) {
  const { generation, launchKey } = reservationOf(worker);
  return withSection(text, CLOSING, [JSON.stringify({ generation, launchKey, receipt: fingerprint(worker), ...outcome })]);
}

export function interruptedRetirement(text: string, current: WorkerRun | undefined) {
  const lines = sectionLines(text, CLOSING);
  if (!lines.length) return text;
  const row = parseJson(lines[0]!);
  if (!current || lines.length !== 1 || !isRecord(row) || row.generation !== current.generation
    || typeof row.launchKey !== "string" || typeof row.receipt !== "string" || typeof row.log !== "string"
    || typeof row.repeat !== "boolean" || !isRecord(row.entry)) return;
  const run = parseRunFile(text);
  const entry = run.launched.find(e => isDeepStrictEqual(row.entry, e));
  if (!entry || !/^[a-f0-9]{64}$/.test(row.receipt) || !row.launchKey || run.launched.filter(e => e.id === entry.id).length !== 1) return;
  const workers = readReservations(current.repository);
  if (!workers) return;
  const matches = workers.filter(w => reservationOf(w).launchKey === row.launchKey || receiptId(w) === entry.id
    || workerTitle(reservationOf(w).target) === entry.title);
  if (matches.length) {
    if (matches.length === 1 && fingerprint(matches[0]!) === row.receipt) return withoutSection(text, CLOSING);
    return;
  }
  const delivery = row.delivery;
  if (delivery !== undefined && delivery !== "pending" && delivery !== "delivered") return;
  const publication = isRecord(row.publication) && typeof row.publication.head === "string" ? { head: row.publication.head } : undefined;
  return finishRetirement(text, { entry, publication, repeat: row.repeat, log: row.log, delivery });
}
