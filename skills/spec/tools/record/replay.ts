import { createHash, randomUUID } from "node:crypto";
import { readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import type { RefPush, Tip } from "../core/land-on-ref";
import { isPlainObject } from "./document";
import type { Intent } from "./outbox";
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
export function reconcileAttempt(port: Pick<RecordPort, "includesAttempt">, tip: Tip, intent: Intent, attempt: Attempt) {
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

// For whoever only shows it. False also when nobody can tell.
export function hasLanded(port: Pick<RecordPort, "includesAttempt">, tip: Tip, { attempt, ...intent }: Intent & { attempt?: Attempt }): boolean {
  return attempt !== undefined && "unchanged" in (reconcileAttempt(port, tip, intent, attempt) ?? {});
}
