import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { ActiveClaudeCapture, ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import type { ClaudeAnswerAuthority } from "../runtime/claude/active-answer";
import type { ClaudeCardAuthority } from "../runtime/claude/active-card-source";
import type { ClaudeEndAuthority } from "../runtime/claude/active-board-end";
import type { ClaudeFieldAuthority } from "../runtime/claude/active-field";
import type { ActiveDecision, ClaudePlanAuthority } from "../runtime/claude/active-plan";
import type { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import { assistantText, load, readStream, tool, user, uuid, validInit, type Stream } from "./installed-claude-file-stream";

type Scope = Parameters<(ClaudePlanAuthority | ClaudeFieldAuthority | ClaudeEndAuthority | ClaudeAnswerAuthority | ClaudeCardAuthority)["authorize"]>[0];
type Turns = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
export const denied = { ok: false, reason: "Verify the controlled SDK session, exact board preview and independent fixture grant." } as const;

function stable({ selectionId, ...caller }: ClaudeEntryReceipt) {
  return caller;
}

function sdkTurns(stream: Stream, path: string, text: string): Turns | undefined {
  const prompts = new Set<string>();
  const turns: Turns["turns"] = [];
  for (const line of text.split("\n")) {
    const row = parseJson(line);
    if (!isRecord(row) || row.type !== "user" || !isRecord(row.message) || typeof row.message.content !== "string") continue;
    const source = stream.turns[turns.length];
    const { promptId, turnPosition } = row;
    if (!source || source.id !== row.uuid || source.text !== row.message.content || !uuid(promptId) || prompts.has(promptId)
      || row.turnPromptId !== promptId || !isRecord(turnPosition)) return;
    const { promptIndex, turnIndex } = turnPosition;
    if (promptIndex !== 0 || typeof turnIndex !== "number" || !Number.isSafeInteger(turnIndex)
      || turnIndex <= (turns.at(-1)?.turnIndex ?? 0)) return;
    prompts.add(promptId);
    const event = source.final && source.events.get(source.final);
    turns.push({ id: source.id, text: source.text, promptId, promptIndex, turnIndex, ...(event && { final: assistantText(event) }) });
  }
  const current = turns.at(-1);
  if (current && turns.length === stream.turns.length)
    return { current, previous: turns.at(-2), turns, file: [path, stream.file, "controlled-sdk"] };
}

export function sdkGrant(input: unknown, scope: Pick<Scope, "caller" | "requestTurn" | "head" | "question">
  & { request: { action: string } }, stream: Pick<Stream, "prior" | "current">) {
  const { prior, current } = stream;
  const session = scope.caller.ref.id;
  if (!prior || !prior.final || scope.requestTurn !== prior.id || !isRecord(input) || Object.keys(input).length !== 8
    || input.approved !== true || input.head !== scope.head || input.action !== scope.request.action
    || !user(input.request, prior.text, session) || !user(input.reply, current.text, session)) return false;
  const { assistant, result, tool: call } = input;
  if (!isRecord(assistant) || !isRecord(result) || !isRecord(call) || assistant.session_id !== session || result.session_id !== session
    || call.session_id !== session || !uuid(call.uuid) || assistant.uuid !== prior.final || assistantText(assistant) !== scope.question
    || result.type !== "result" || result.is_error !== false || result.result !== scope.question) return false;
  const observed = prior.events.get(prior.final);
  const issued = tool(call);
  return !!observed && assistantText(observed) === scope.question && !!issued && isDeepStrictEqual(issued, tool(prior.events.get(call.uuid)));
}

export function sdkEvidence(root: string, home: string, caller: ClaudeEntryReceipt) {
  const init = load(join(root, "claude-init.json"), 1024 * 1024);
  const stream = readStream(home, caller);
  if (!stream || !validInit(parseJson(init.text), caller)) return;
  const path = stream.file.split("|").slice(0, -2).join("|");
  const raw = load(path, 32 * 1024 * 1024);
  if (raw.id !== stream.file) return;
  const turns = sdkTurns(stream, path, raw.text);
  if (turns) return { stream, turns, init, raw };
}

type Options = { root: string; home: string; request: Scope["request"]; text: string; confirm: boolean };

export function boardStream(active: ActiveClaudeCapture, options: Options) {
  const { root, home, request, text, confirm } = options;
  const caller = active.receipt;
  function evidence() {
    const data = sdkEvidence(root, home, caller);
    if (!data || (confirm ? data.stream.prior : data.stream.current)?.text !== text) return;
    const grant = confirm ? load(join(root, "claude-" + request.action + ".json"), 1024 * 1024) : undefined;
    return { ...data, grant };
  }
  const first = evidence();
  async function current(signal: AbortSignal) {
    if (!first || signal.aborted) return;
    const actor = await active.refresh(signal);
    if (actor.ok && isDeepStrictEqual(caller, actor.value) && isDeepStrictEqual(first, evidence()) && !signal.aborted) return first;
  }
  const read: typeof readPickupTurns = async (folder, cwd, session, signal) => {
    if (home !== folder || caller.cwd !== cwd || caller.ref.id !== session) return;
    return structuredClone((await current(signal))?.turns);
  };
  async function authorize<S extends Scope>(scope: S, signal: AbortSignal) {
    const data = await current(signal);
    if (!data?.grant || scope.selectionId !== scope.caller.selectionId || !isDeepStrictEqual(stable(caller), stable(scope.caller))
      || !isDeepStrictEqual(request, scope.request) || !sdkGrant(parseJson(data.grant.text), scope, data.stream)) return denied;
    const value: ActiveDecision<S> = { scope, turn: data.stream.current.id, approved: true, unanswered: false };
    return { ok: true, value } as const;
  }
  return { read, authorize };
}
