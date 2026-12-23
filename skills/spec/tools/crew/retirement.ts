import { storedGrant, writeGrant } from "./run-authority";
import type { PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { sectionLines, withSection, withoutSection } from "../core/markdown-sections";
import { parseLaunchTitle } from "../launch/title";
import { receiptId, workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import type { ClosedWork } from "./closed-work";
import type { UnlandedPhase } from "./landed-work";
import type { Pick as Work } from "./pick";
import { parseRunFile, withLaunched, withLog, type LaunchedEntry } from "./run-state";

const CLOSING = "Closing worker";
const AGAIN = "Continue phase";
const DELIVERY = "Pending final PR";
const STOOD_DOWN = "Stood down";

const stoodDownPrefix = ({ spec, phase }: Work) => "- " + spec + " " + phase + " · tree ";

// Phases a person stopped. Only a targeted launch starts them again.
export function stoodDownRows(text: string, work: Work): string[] {
  return sectionLines(text, STOOD_DOWN).filter(line => line.startsWith(stoodDownPrefix(work)));
}

function stoodDownTree(row: string, work: Work): string | undefined {
  return row.slice(stoodDownPrefix(work).length).split(" · ")[0] || undefined;
}

function standDown(text: string, title: string, tree: string): string {
  const { spec, phase } = parseLaunchTitle(title) ?? {};
  if (!spec || !phase) return text;
  const old = stoodDownRows(text, { spec, phase });
  return withSection(text, STOOD_DOWN, [...sectionLines(text, STOOD_DOWN).filter(line => line.trim() && !old.includes(line)),
    stoodDownPrefix({ spec, phase }) + tree + " · told to stop before it claimed the phase"]);
}

export const unfinishedIn = (text: string) => [CLOSING, AGAIN].some(key => sectionLines(text, key).length);

// What the run file says about phases whose workers ended. In the hub their rows say it.
export function decidedIn(text: string): Pick<ClosedWork, "again" | "stoodDown"> {
  return { again: continuations(text), stoodDown(work) {
    const rows = stoodDownRows(text, work);
    const cwd = rows.length === 1 ? stoodDownTree(rows[0]!, work) : undefined;
    return rows.length ? { ...(cwd && { cwd }) } : undefined;
  } };
}

export function continuations(text: string) {
  return sectionLines(text, AGAIN).flatMap(line => {
    const title = parseLaunchTitle(line);
    return title?.sub === "execute" && title.phase ? [{ spec: title.spec, phase: title.phase }] : [];
  });
}

export function consumePickup(text: string, entries: readonly LaunchedEntry[]) {
  const next = consumeContinuation(text, entries);
  const saved = sectionLines(next, STOOD_DOWN);
  const started = entries.flatMap(({ title }) => {
    const { sub, spec, phase } = parseLaunchTitle(title) ?? {};
    return sub === "execute" && spec && phase ? stoodDownRows(next, { spec, phase }) : [];
  });
  return started.length ? withSection(next, STOOD_DOWN, saved.filter(line => !started.includes(line))) : next;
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
  // Set when its work landed.
  publication?: { head: string };
  entry: LaunchedEntry;
  log: string;
  repeat: boolean;
  delivery?: "pending" | "delivered";
  // The folder of a worker that a person stopped. Its phase is not offered again by itself.
  stoodDown?: string;
}

export function finishRetirement(text: string, outcome: Retirement) {
  const { entry, log, repeat, delivery, stoodDown } = outcome;
  const run = parseRunFile(text);
  let next = withLog(withLaunched(withoutSection(text, CLOSING), run.launched.filter(e => e.id !== entry.id)), [log]);
  if (repeat) next = withSection(next, AGAIN, [...new Set([...sectionLines(next, AGAIN), entry.title])]);
  if (stoodDown) next = standDown(next, entry.title, stoodDown);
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
  const stoodDown = typeof row.stoodDown === "string" ? row.stoodDown : undefined;
  return finishRetirement(text, { entry: { id, title, at }, publication, repeat: row.repeat, log: row.log, delivery, ...(stoodDown && { stoodDown }) });
}
