import { constants, lstatSync, readdirSync, realpathSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";

type Row = Record<string, unknown>;
interface Turn {
  id: string;
  promptId: string;
  promptIndex: number;
  turnIndex: number;
  text: string;
  final?: string;
}

const MAX_BYTES = 32 * 1024 * 1024;
const uuid = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);

function exactTranscript(home: string, session: string) {
  if (!uuid(session)) return;
  const projects = join(home, "projects");
  if (realpathSync.native(projects) !== projects) return;
  let file: string | undefined;
  for (const folder of readdirSync(projects, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const path = join(projects, folder.name, session + ".jsonl");
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!entry) continue;
    if (file || !entry.isFile() || entry.nlink !== 1 || realpathSync.native(path) !== path) return;
    file = path;
  }
  return file;
}

function typedPrompt(row: Row, message: Row): Turn | undefined {
  const pos = row.turnPosition;
  if (row.entrypoint !== "cli" || row.promptSource !== "typed" || row.turnOrigin !== "human"
    || row.userType !== "external" || "rowSource" in row || "isMeta" in row || "sourceToolAssistantUUID" in row
    || row.isCompactSummary || row.isSynthetic || row.isVisibleInTranscriptOnly
    || !uuid(row.uuid) || !uuid(row.promptId) || row.promptId !== row.turnPromptId
    || !isRecord(pos) || typeof pos.promptIndex !== "number" || !Number.isSafeInteger(pos.promptIndex) || pos.promptIndex < 1
    || typeof pos.turnIndex !== "number" || !Number.isSafeInteger(pos.turnIndex) || pos.turnIndex < 1
    || typeof message.content !== "string" || !message.content.trim()) return;
  return { id: row.uuid, promptId: row.promptId, promptIndex: pos.promptIndex, turnIndex: pos.turnIndex, text: message.content };
}

function step(row: Row, turn: Turn, tools: Set<string>) {
  const message = row.message;
  if (!isRecord(message) || message.role !== row.type || !Array.isArray(message.content) || !message.content.length || turn.final
    || ("turnPromptId" in row && row.turnPromptId !== turn.promptId)) return false;
  for (const block of message.content) {
    if (!isRecord(block)) return false;
    if (row.type === "user") {
      if (block.type !== "tool_result" || typeof block.tool_use_id !== "string" || !tools.delete(block.tool_use_id)) return false;
    } else if (block.type === "tool_use") {
      if (typeof block.id !== "string" || !block.id || tools.has(block.id)) return false;
      tools.add(block.id);
    } else if (block.type === "text") {
      if (message.stop_reason !== "end_turn" || message.content.length !== 1 || typeof block.text !== "string"
        || !block.text.trim() || tools.size || row.isApiErrorMessage || row.isSynthetic
        || row.isMeta || row.isVisibleInTranscriptOnly || message.model === "<synthetic>") return false;
      turn.final = block.text;
    } else if (block.type !== "thinking" && block.type !== "redacted_thinking") return false;
  }
  return true;
}

function parse(text: string, cwd: string, sessionId: string, signal: AbortSignal, observeStep?: (row: Row) => void, stage?: "findings") {
  const turns: Turn[] = [];
  const seen = new Set<string>();
  const prompts = new Set<string>();
  const tools = new Set<string>();
  let parent: string | null = null;
  if (!text.endsWith("\n")) return;
  for (const line of text.slice(0, -1).split("\n")) {
    const row = parseJson(line);
    if (signal.aborted || !isRecord(row)) return;
    if (row.type === "data-flow-records" && !("message" in row)) continue;
    if (!("uuid" in row || "parentUuid" in row || "message" in row)
      && row.type !== "user" && row.type !== "assistant") continue;
    if (!uuid(row.uuid) || seen.has(row.uuid) || row.parentUuid !== parent || row.sessionId !== sessionId
      || row.isSidechain !== false || row.cwd !== cwd) return;
    parent = row.uuid;
    seen.add(row.uuid);
    if (row.type === "attachment" || (row.type === "system" && (row.subtype === "stop_hook_summary" || row.subtype === "turn_duration"))) continue;
    if ((row.type !== "user" && row.type !== "assistant") || !isRecord(row.message) || row.message.role !== row.type) return;
    const last = turns.at(-1);
    if (row.type === "user" && typeof row.message.content === "string") {
      const prompt = typedPrompt(row, row.message);
      if (!prompt || prompts.has(prompt.promptId) || tools.size
        || (last && (!last.final || prompt.promptIndex !== last.promptIndex + 1 || prompt.turnIndex <= last.turnIndex))) return;
      prompts.add(prompt.promptId);
      turns.push(prompt);
    } else {
      if (!last || !step(row, last, tools)) return;
      observeStep?.(row);
    }
  }
  const current = turns.at(-1);
  if (!current || (stage ? !current.final : current.final)) return;
  return { current, previous: turns.at(-2), turns };
}

export async function readPickupTurns(home: string, cwd: string, sessionId: string, signal: AbortSignal,
  observeStep?: (row: Row) => void, stage?: "findings") {
  if (signal.aborted) return;
  const path = exactTranscript(home, sessionId);
  if (!path) return;
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size > MAX_BYTES || (process.getuid && Number(before.uid) !== process.getuid())) return;
    const data = await file.readFile({ signal });
    const after = lstatSync(path, { bigint: true });
    if (signal.aborted || before.dev !== after.dev || before.ino !== after.ino || before.ctimeNs !== after.ctimeNs
      || BigInt(data.length) !== before.size || path !== exactTranscript(home, sessionId)) return;
    const turns = parse(new TextDecoder("utf-8", { fatal: true }).decode(data), cwd, sessionId, signal, observeStep, stage);
    if (turns) return { ...turns, file: [path, String(before.dev), String(before.ino)] };
  } finally { await file.close(); }
}
