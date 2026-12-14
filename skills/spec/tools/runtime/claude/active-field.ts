import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { sameActor } from "../../sessions/session-doc";
import { scopedFieldPreview, type FieldReader } from "../codex/field-request-preview";
import { fieldAnswer, fieldText, validFieldRequest, type FieldRequest } from "../codex/field-request-target";
import { readEntry } from "../codex/managed-entry-intent";
import { runPairedExport, type RecordScope } from "../codex/paired-export";
import { runPairedField, type FieldScope } from "../codex/paired-fields";
import { systemBoardWriter } from "../codex/paired-board-writer";
import type { SessionOperation } from "../codex/paired-session";
import type { ClaudeEntryReceipt } from "./active-capture";
import { rememberJoinedStamp } from "./active-board-stamp";
import { confirmRegistrationEnd, type ClaudeEndAuthority, type EndRequest } from "./active-board-end";
import { endActiveField } from "./active-field-end";
import { approval, type ActiveDecision } from "./active-plan";
import { activePlanWriter } from "./active-plan-writer";
import type { ClaudePairedDeps } from "./paired-entry";
import { readPickupTurns } from "./pickup-authority-transcript";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type Bound = ReturnType<Writer["bind"]>;
type Turns = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
type Operation = FieldScope["operation"] | RecordScope["operation"] | SessionOperation;
type Scope = (FieldScope | RecordScope) & {
  caller: ClaudeEntryReceipt; request: FieldRequest; question: string; requestTurn: string;
  tip: string; end?: string; originKey: string; head: string; branch: string;
};
export interface ClaudeFieldAuthority {
  request?: FieldRequest;
  authorize(scope: Scope, signal: AbortSignal): Promise<Result<ActiveDecision<Scope>>>;
}

export type ActiveFieldSelection = { kind: "active-claude-field" };
const writers = new WeakMap<ActiveFieldSelection, { writer: Bound; operation: Operation }>();

export function selectedActiveField(input: ActiveFieldSelection, operation: Operation) {
  const selected = writers.get(input);
  writers.delete(input);
  return selected && isDeepStrictEqual(selected.operation, operation) ? selected.writer : undefined;
}

async function select<T>(writer: Bound, operation: Operation, run: (input: ActiveFieldSelection) => Promise<T>) {
  const token = { kind: "active-claude-field" } as const;
  writers.set(token, { writer, operation: structuredClone(operation) });
  try { return await run(token); } finally { writers.delete(token); }
}

export function confirmActiveClaudeEnd(input: EndRequest, authority: ClaudeEndAuthority, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns) {
  return confirmRegistrationEnd(input, { authority, select, deps, read });
}

const stale = { ok: false, reason: "Verify the live Claude caller, origin and pending field. Prepare a fresh preview before confirming." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const transcript = ({ home, caller }: Writer, read: typeof readPickupTurns) =>
  read(home, caller.cwd, caller.ref.id, AbortSignal.timeout(5_000));
const pathFor = (writer: Writer, turn: string) =>
  join(writer.caller.common, "spec-driven-claude-field-" + digest([writer.caller.ref, turn]) + ".json");

function preview(writer: Writer, request: FieldRequest, turns: Turns, prompt: Turns["current"]) {
  if (prompt.text !== fieldText(request)) return;
  const { selectionId, ...caller } = writer.caller;
  const { id, promptId, turnIndex, promptIndex } = prompt;
  const base = writer.bind({ spent: () => false, granted: async () => false }).scope;
  const pin = { ...writer.pin, caller, file: turns.file, originalTurn: id, promptId, turnIndex, promptIndex };
  const reader: FieldReader = {
    common: caller.common, cwd: caller.cwd, holder: base.holder, git: writer.git, pin,
    input: { expectedOwn: caller.ref },
    select: async () => ({ generation: writer.generation, base }),
  };
  return scopedFieldPreview(reader, request);
}

export async function prepareActiveClaudeField(input: FieldRequest, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    if (!validFieldRequest(request)) return stale;
    const writer = await activePlanWriter(deps);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const draft = await preview(writer, request, turns, turns.current);
    if (!draft?.ok) return draft ?? stale;
    if (!await writer.current() || !isDeepStrictEqual(turns, await transcript(writer, read))
      || !createExclusive(pathFor(writer, turns.current.id), draft.receipt, crypto.randomUUID())) return stale;
    return { ok: true, value: draft.question() };
  } catch { return stale; }
}

function selectedField(writer: Writer, turns: Turns, input?: FieldRequest) {
  if (input !== undefined) {
    const request = structuredClone(input);
    if (!validFieldRequest(request, "preview") || turns.current.text !== fieldText(request)) return;
    const file = pathFor(writer, turns.current.id);
    if (readEntry(file) !== undefined) return;
    return { prior: turns.current, file, saved: undefined, request };
  }
  const prior = turns.previous;
  if (!prior?.final) return;
  const file = pathFor(writer, prior.id);
  const saved = readEntry(file);
  const row = parseJson(saved ?? "");
  if (saved && isRecord(row) && validFieldRequest(row.request)) return { prior, file, saved, request: row.request };
}

export async function confirmActiveClaudeField(authority: ClaudeFieldAuthority, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns) {
  try {
    if (typeof authority?.authorize !== "function") return stale;
    const writer = await activePlanWriter(deps);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const selected = selectedField(writer, turns, authority.request);
    if (!selected) return stale;
    const { prior, file, saved, request } = selected;
    const draft = await preview(writer, request, turns, prior);
    if (!draft?.ok || (saved && (saved !== draft.receipt || draft.question() !== prior.final
      || fieldAnswer(draft.command) !== turns.current.text))) return stale;
    const { scope, tip, end } = draft;
    const question = saved ? draft.question() : prior.text;
    const { caller, pin: { head, branch, originKey } } = writer;
    const exact = { ...scope, request, caller, head, branch, originKey, question, tip, requestTurn: prior.id, ...(end && { end }) };
    const expected = { scope: exact, turn: turns.current.id, approved: true, unanswered: false };
    const stamp = () => lstatSync(turns.file[0]!, { bigint: true }).ctimeNs;
    const original = stamp();
    const consumed = JSON.stringify({ spent: digest([draft.receipt, turns.current.id, caller.selectionId]) });
    const spent = () => readEntry(file) === consumed && stamp() === original;
    const granted = async () => spent() && await approval(authority, expected) && isDeepStrictEqual(turns, await transcript(writer, read)) && spent();
    const authorize = async (observed: FieldScope | RecordScope) => {
      if (!isDeepStrictEqual(observed, scope) || !await approval(authority, expected) || !await writer.current()
        || !isDeepStrictEqual(turns, await transcript(writer, read)) || stamp() !== original || !changeIfUnchanged(file, saved, consumed)) return stale;
      return { ok: true, value: true } as const;
    };
    const bound = writer.bind({ spent, granted });
    const { operation } = scope;
    const result = await select(bound, operation, token => operation.action === "field"
      ? runPairedField(token, operation, authorize, { ...systemBoardWriter, fieldTip: tip })
      : runPairedExport(token, operation, authorize));
    if (!result.ok) return result;
    const { value, attemptedBy } = result;
    if (!attemptedBy || !sameActor(attemptedBy, { ref: caller.ref, host: scope.holder.host })) return stale;
    if (!end && value.kind === "landed" && value.sha) {
      rememberJoinedStamp(writer, { spec: draft.spec, transcript: turns.file, prior: tip, sha: value.sha, joined: false, spent });
    }
    if (!end || value.kind === "queued") return result;
    if ((value.kind !== "landed" && value.kind !== "synced") || !value.sha) return stale;
    const ended = await endActiveField({ writer, spent, granted, select }, { spec: draft.spec, before: end, published: value.sha }, deps);
    if (ended) return { ...result, ended };
    return { ok: false, status: "pending-end", published: value.sha, attemptedBy,
      reason: "The field is published. Verify this Claude registration before closing. Do not publish again." } as const;
  } catch { return { ok: false, reason: "Check the board and pending field before retrying this Claude request." } as const; }
}
