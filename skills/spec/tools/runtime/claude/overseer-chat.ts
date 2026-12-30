import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { defaultClaudeHome } from "../../sessions/live";
import { endOfAnswer, queuedId, type OverseerChat, type PersonMessage } from "../overseer-chat";
import { shellQuote } from "../../launch/command-line";

// `<home>/projects/<folder>/<session>.jsonl`, one row per line. The session can have worked in several folders.
export function claudeChat(home: string): OverseerChat {
  return {
    async messages(session) {
      const read = transcript(home, session);
      return read.ok ? { ok: true, value: personMessages(read.value) } : read;
    },
    async permissions(session) {
      const read = transcript(home, session);
      if (!read.ok) return read;
      const mode = latestMode(read.value);
      return mode === undefined ? { ok: false, reason: "its transcript names no permission mode" } : { ok: true, value: mode };
    },
    // Another folder than the usual one has to be named, because a new terminal may not know it.
    show: async (session) => ({ command: `${home === defaultClaudeHome({}) ? "" : `CLAUDE_CONFIG_DIR=${shellQuote(home)} `}claude attach ${session.split("-")[0]}` }),
  };
}

function transcript(home: string, session: string): Result<string> {
  if (!/^[a-z0-9-]+$/i.test(session)) return { ok: false, reason: `${session} is no Claude session` };
  try {
    const projects = join(home, "projects");
    const files = readdirSync(projects).map((folder) => join(projects, folder, `${session}.jsonl`)).filter((file) => existsSync(file));
    return files.length ? { ok: true, value: files.map((file) => readFileSync(file, "utf8")).join("\n") } : { ok: false, reason: `its transcript is not in ${projects}` };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

// A person can change it at any time, and one session can have rows in several files.
function latestMode(jsonl: string): string | undefined {
  let latest: { mode: string; at: number } | undefined;
  for (const line of jsonl.split("\n")) {
    const row = line.includes('"permissionMode"') ? parseJson(line) : undefined;
    if (!isRecord(row) || row.isSidechain === true || typeof row.permissionMode !== "string" || !/^[a-z]+$/i.test(row.permissionMode)) continue;
    const at = timeOf(row) ?? latest?.at ?? 0;
    if (!latest || at >= latest.at) latest = { mode: row.permissionMode, at };
  }
  return latest?.mode;
}

type Row = Record<string, unknown>;

// How Claude Code 2.1.357 says that a person wrote it. `human` alone is also on the prompt our tools start a session with.
const BY_A_PERSON = ["typed", "queued", "suggestion_accepted"];

// Of the many rows only these can be one of a person, end an answer or wait in the queue.
const MAY_COUNT = /"kind":\s*"human"|"type":\s*"(assistant|queue-operation)"/;

// Our tools start chats in the background, and a plain text they start one with is marked as typed.
const isInBackground = (jsonl: string) => jsonl.split("\n").some((line) => {
  const row = line.includes('"sessionKind"') ? parseJson(line) : undefined;
  return isRecord(row) && row.sessionKind === "bg";
});

function personMessages(jsonl: string): PersonMessage[] {
  const firstMayBeOurs = isInBackground(jsonl);
  const messages = new Map<string, PersonMessage>();
  let before = "", waiting: PersonMessage[] = [], isFirst = true;
  for (const line of jsonl.split("\n")) {
    const row = MAY_COUNT.test(line) ? parseJson(line) : undefined;
    if (!isRecord(row) || row.isSidechain === true) continue;
    if (row.type === "assistant") before = textOf(isRecord(row.message) ? row.message.content : undefined, "") || before;
    // Whatever leaves the queue has a row of its own then, or the person took it back.
    if (row.type === "queue-operation") waiting = row.operation === "enqueue" ? [...waiting, ...inQueue(row)] : [];
    const said = personRow(row);
    if (!said) continue;
    const isLaunchPrompt = isFirst && said.source === undefined, isPerson = said.isPerson && !(isFirst && firstMayBeOurs);
    isFirst = false;
    if (isLaunchPrompt || typeof row.uuid !== "string" || messages.has(row.uuid)) continue;
    const at = timeOf(row);
    messages.set(row.uuid, { id: row.uuid, text: asTyped(said.text), sender: isPerson ? "person" : "unclear", ...(at !== undefined && { at }), ...(before && { before: endOfAnswer(before) }) });
  }
  return [...messages.values(), ...waiting];
}

function personRow(row: Row): { text: string; source?: unknown; isPerson: boolean } | undefined {
  if (row.isMeta === true || row.isCompactSummary === true) return undefined;
  // Typed while the session worked, and read between two of its steps.
  if (row.type === "attachment" && isRecord(row.attachment) && row.attachment.type === "queued_command") {
    const { origin = row.origin, prompt } = row.attachment;
    return isHuman(origin) ? { text: textOf(prompt), source: "queued", isPerson: true } : undefined;
  }
  if (row.type !== "user" || !isHuman(row.origin) || !isRecord(row.message)) return undefined;
  const { promptSource: source } = row;
  return { text: textOf(row.message.content), source, isPerson: typeof source === "string" && BY_A_PERSON.includes(source) };
}

const isHuman = (origin: unknown) => isRecord(origin) && origin.kind === "human";

// Its session may end before it reads this. The row doesn't say who sent it.
function inQueue(row: Row): PersonMessage[] {
  const at = timeOf(row), { content } = row;
  if (at === undefined || typeof content !== "string" || !content.trim() || content.startsWith("<task-notification>")) return [];
  return [{ id: queuedId(at), text: asTyped(content), sender: "unclear", at }];
}

function timeOf({ timestamp }: Row): number | undefined {
  const at = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  return Number.isNaN(at) ? undefined : at;
}

function textOf(content: unknown, other = "[an attachment without text]"): string {
  if (typeof content === "string") return content;
  const texts = Array.isArray(content) ? content.flatMap((part) => isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];
  return texts.join("\n") || other;
}

// `/spec oversee-crew reports` is kept as three tags.
function asTyped(text: string): string {
  const name = /<command-name>(.*?)<\/command-name>/s.exec(text)?.[1];
  const args = /<command-args>(.*?)<\/command-args>/s.exec(text)?.[1];
  return name === undefined ? text : [name.trim(), args?.trim()].filter(Boolean).join(" ");
}
