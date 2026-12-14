import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import type { FileChange, RefPush, Tip } from "../core/land-on-ref";
import { isPlainObject, parseDoc } from "./document";
import type { Intent, OutboxEntry } from "./outbox";
import type { RecordPort } from "./ref";

export interface Attempt {
  nonce: string;
  commit: string;
  previous?: string[];
}

interface Sender {
  current(): boolean;
  reserve(attempt: Attempt): { file: string; text: string };
}

export function firstPush(port: RecordPort, intent: Intent, writer: Sender) {
  let pending = false;
  const tracked = trackPush(port, intent, (attempt, lease) => {
    if (!writer.current()) return { kind: "failed", reason: "writer or intent changed before push" };
    const { file, text } = writer.reserve(attempt);
    if (!writer.current() || readIfPresent(file) !== text) {
      removeIfUnchanged(file, text);
      return { kind: "failed", reason: "pending change or writer replaced before push" };
    }
    const result = port.push(attempt.commit, lease);
    if ((result.kind === "pushed" || result.kind === "offline") && !writer.current()) {
      return { kind: "failed", reason: "writer changed during push; verify the pending change before retrying" };
    }
    if (result.kind === "offline") {
      pending = readIfPresent(file) === text;
      return pending ? result : { kind: "failed", reason: "pending change replaced during push" };
    }
    if (!removeIfUnchanged(file, text)) return { kind: "failed", reason: "cannot retire pending change; verify before retrying" };
    return result;
  });
  return { port: tracked, pending: () => pending };
}

function commitId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
}

export function validAttempt(value: unknown): value is Attempt {
  return isPlainObject(value) && Object.keys(value).every((key) => ["nonce", "commit", "previous"].includes(key))
    && typeof value.nonce === "string" && /^[a-f0-9-]{36}$/.test(value.nonce)
    && commitId(value.commit) && (value.previous === undefined
      || (Array.isArray(value.previous) && value.previous.length > 0 && value.previous.every(commitId)));
}

// Identical additions may be intentional. Bind this attempt to the exact queued actor and payload
// without exposing the local session or machine in the commit message.
function trailer({ session, actor, command, args }: Intent, nonce: string, previous?: string): string {
  const payload = JSON.stringify({ nonce, session, actor, command, args, previous });
  return "Spec-Intent: " + createHash("sha256").update(payload).digest("hex");
}

export function trackPush(port: RecordPort, intent: Intent & { attempt?: Attempt }, push: (attempt: Attempt, lease: Tip) => RefPush): RecordPort {
  const prior = intent.attempt;
  const nonce = prior?.nonce ?? randomUUID();
  const marker = trailer(intent, nonce, prior?.commit);
  const history = prior ? { previous: [...(prior.previous ?? []), prior.commit] } : {};
  return {
    ...port,
    commit: (base, changes, message) => port.commit(base, changes, message + "\n\n" + marker),
    push: (commit, lease) => push({ commit, nonce, ...history }, lease),
  };
}

// The earlier push can win its lease during a retry whose own response is lost.
// Each trailer binds the preceding commit so dropping a receipt cannot authorize a duplicate.
export function reconcileAttempt(port: RecordPort, tip: Tip, intent: Intent, attempt: Attempt) {
  const failed = { kind: "failed", reason: "cannot verify previous record push" } as const;
  if (!validAttempt(attempt)) return failed;
  const previous = [...(attempt.previous ?? [])];
  if (new Set([...previous, attempt.commit]).size !== previous.length + 1) return failed;
  let landed = false;
  let commit: string | undefined = attempt.commit;
  while (commit) {
    const marker = trailer(intent, attempt.nonce, previous.at(-1));
    const checked = tip.kind === "at" && port.includesAttempt?.(tip.sha, commit, marker);
    if (!checked || !checked.ok || (landed && checked.value)) return failed;
    landed ||= checked.value;
    commit = previous.pop();
  }
  if (landed) return { unchanged: true } as const;
}

export interface ReceiptSnapshot {
  entry: OutboxEntry;
  file: string;
  text: string;
}

export function soleReceipt(dir: string, entries: OutboxEntry[]): ReceiptSnapshot | undefined {
  const [entry] = entries;
  if (entries.length !== 1 || !entry || entry.blocked || !entry.actor || !entry.attempt
    || !Number.isSafeInteger(entry.n) || entry.n < 1 || !lstatSync(dir).isDirectory()) return;
  const file = join(dir, entry.n + ".json");
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || readdirSync(dir).length !== 1) return;
  const text = readIfPresent(file);
  if (text && isDeepStrictEqual(parseDoc(text), entry)) return { entry, file, text };
}

export function sameReceipt(dir: string, snapshot: ReceiptSnapshot, lock?: string) {
  const names = readdirSync(dir).filter(name => name !== lock);
  const info = lstatSync(snapshot.file, { throwIfNoEntry: false });
  return lstatSync(dir).isDirectory() && names.length === 1 && names[0] === snapshot.entry.n + ".json"
    && !!info?.isFile() && info.nlink === 1 && readIfPresent(snapshot.file) === snapshot.text;
}

interface Approval {
  tip: Tip;
  changes: readonly FileChange[];
  receipt?: ReceiptSnapshot;
  current(): boolean;
  queueMatches(): boolean;
}

function approvedMarkers(receipt?: ReceiptSnapshot) {
  const markers = new Map<string, string>();
  const attempt = receipt?.entry.attempt;
  if (receipt && attempt) {
    const chain = [...(attempt.previous ?? []), attempt.commit];
    chain.forEach((sha, i) => markers.set(sha, trailer(receipt.entry, attempt.nonce, chain[i - 1])));
  }
  return markers;
}

// A lease refusal spends this approval. Even an unchanged retry could retire a different receipt.
export function approvedRecordPort(port: RecordPort, approval: Approval): RecordPort {
  const { tip, changes, current, queueMatches } = approval;
  const failed = { kind: "failed", reason: "Board or approval changed. Review again." } as const;
  const denied = { ok: false, reason: failed.reason } as const;
  const markers = approvedMarkers(approval.receipt);
  let prepared: string | undefined;
  let attempted = false;
  return {
    ...port,
    fetchTip() {
      if (attempted || !current()) return failed;
      const fresh = port.fetchTip();
      return isDeepStrictEqual(fresh, tip) && current() && queueMatches() ? tip : failed;
    },
    includesAttempt(head, sha, marker) {
      if (tip.kind !== "at" || head !== tip.sha || markers.get(sha) !== marker || !current() || !queueMatches()) return denied;
      const result = port.includesAttempt?.(head, sha, marker);
      return result && current() && queueMatches() ? result : denied;
    },
    commit(base, files, message) {
      if (prepared || !isDeepStrictEqual(base, tip) || !isDeepStrictEqual(files, changes) || !current() || !queueMatches()) return denied;
      const result = port.commit(base, files, message);
      if (!current() || !queueMatches()) return denied;
      if (result.ok) prepared = result.value;
      return result;
    },
    push(commit, lease) {
      if (attempted || commit !== prepared || !isDeepStrictEqual(lease, tip) || !current()) return failed;
      attempted = true;
      const result = port.push(commit, lease);
      return result.kind === "refused" ? failed : result;
    },
  };
}
