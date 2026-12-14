import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ClaimRequest } from "../../claims/managed";
import { readClaimDocuments } from "../../claims/read-documents";
import type { Holder } from "../../claims/remote-payload";
import { claimFile } from "../../claims/store";
import { stateDirIn } from "../../core/git";
import type { Result } from "../../core/result";
import { reservationDocument, reservationOf } from "../../crew/reservations-document";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { pendingInteractiveLaunches } from "../../launch/managed-terminal-state";
import { listOutbox } from "../../record/outbox";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../../sessions/own";
import { sameHost } from "../../sessions/session-doc";
import type { SessionRef } from "../sessions";
import { finishedCrew } from "../writer-state";
import type { PendingReceiver } from "./held-receiver";
import type { WriterProjectEvidence } from "./writer-pair";

const UNKNOWN = { ok: false, reason: "cannot verify local claims or pending writers" } as const;

function files(dir: string) {
  const folder = lstatSync(dir, { throwIfNoEntry: false });
  if (!folder) return [];
  if (!folder.isDirectory()) throw Error("unsafe writer directory");
  return readdirSync(dir, { withFileTypes: true }).map(entry => {
    if (!entry.isFile()) throw Error("unverified pending writer");
    return entry.name;
  });
}

function localJobs(state: string, common: string, holder: Holder, receiver?: PendingReceiver): Result<SessionRef[]> {
  if (files(join(state, "prune")).some(name => !["last.txt", "last.log"].includes(name))
    || files(join(state, "page")).some(name => name !== "server.log")) return UNKNOWN;
  const jobs: SessionRef[] = [];
  const launches = pendingInteractiveLaunches(state);
  if (!launches.ok) return launches;
  const pending = launches.value.filter(row => !row.observed);
  if (receiver) {
    if (!isDeepStrictEqual(pending, [receiver.attempt]) || !receiver.pending()) return UNKNOWN;
    if (receiver.root) jobs.push(receiver.root.ref);
  } else if (pending.length) return UNKNOWN;
  for (const { observed } of launches.value) if (observed) jobs.push(observed.ref);
  const crew = join(state, "crew");
  for (const name of files(crew)) {
    if (finishedCrew(crew, name)) continue;
    if (name !== "reservations.json") return UNKNOWN;
    const workers = reservationDocument(readFileSync(join(crew, name), "utf8"), common);
    if (!workers) return UNKNOWN;
    for (const worker of workers) {
      const reservation = reservationOf(worker);
      const ref = "handle" in worker ? worker.handle.session : worker.session;
      if (!ref || !sameHost(reservation.machine, holder.host) || reservation.user !== holder.user) return UNKNOWN;
      jobs.push(ref);
    }
  }
  const outbox = join(state, "outbox");
  const names = files(outbox);
  const entries = listOutbox(outbox, [CLAUDE_CODE_SOURCE, LOCAL_CODEX]);
  if (entries.length !== names.length) return UNKNOWN;
  for (const entry of entries) {
    if (entry.blocked || !entry.session || (entry.actor && !sameHost(entry.actor.host, holder.host))) return UNKNOWN;
    jobs.push(entry.actor?.ref ?? legacyClaudeRef(entry.session));
  }
  return { ok: true, value: jobs };
}

function readLocalWriters(common: string, holder: Holder, locked?: ClaimRequest, receiver?: PendingReceiver):
  Result<Pick<WriterProjectEvidence, "documents" | "localJobs">> {
  if (!lstatSync(common).isDirectory()) return UNKNOWN;
  const state = stateDirIn(common);
  const folder = lstatSync(state, { throwIfNoEntry: false });
  if (!folder) return { ok: true, value: { documents: [], localJobs: [] } };
  if (!folder.isDirectory()) return UNKNOWN;
  const claims = join(state, "claims");
  const lock = locked && claimFile(claims, locked.spec, locked.phase) + ".lock";
  const names = files(claims).filter(name => join(claims, name) !== lock);
  const docs = readClaimDocuments(claims, CLAUDE_CODE_SOURCE);
  if (!docs.ok) return docs;
  if (names.length !== docs.value.length) return UNKNOWN;
  const jobs = localJobs(state, common, holder, receiver);
  return jobs.ok ? { ok: true, value: { documents: docs.value, localJobs: jobs.value } } : jobs;
}

export function localWriters(common: string, holder: Holder, origin: string, receiver?: PendingReceiver) {
  const read = readLocalWriters(common, holder, undefined, receiver);
  if (read.ok && read.value.documents.some(({ record }) =>
    record.originClaimSha !== undefined && record.originKey !== origin)) return UNKNOWN;
  return read;
}

export function unchangedLocalWriters(common: string, project: WriterProjectEvidence, locked?: ClaimRequest) {
  const { documents, localJobs, holder } = project;
  const read = readLocalWriters(common, holder, locked);
  return read.ok && isDeepStrictEqual(read.value, { documents, localJobs });
}
