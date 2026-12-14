import { constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync, closeSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";

type Row = Record<string, unknown>;
type Turn = { id: string; text: string; events: Map<string, Row>; final?: string };
export type Stream = { current: Turn; prior?: Turn; turns: Turn[]; file: string };
export type Action = "resume" | "sync" | "start" | "file-note" | "handoff" | "retry" | "publish" | "reconcile" | "update" | "retry-feature";
export const answer = { resume: "Yes, resume", "file-note": "Yes, write the local note", handoff: "Yes, publish and hand off",
  retry: "Yes, retry and hand off", publish: "Yes, publish and hand off", reconcile: "Yes, reconcile and hand off",
  update: "Yes, update the board", sync: "Yes, sync", start: "Yes, start", "retry-feature": "Yes, retry the feature push" };
export const uuid = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);

export function load(path: string, max: number) {
  if (realpathSync.native(path) !== path) throw Error("use an exact physical file");
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(file, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size > max || (process.getuid && Number(before.uid) !== process.getuid()))
      throw Error("unsafe approval file");
    const raw = readFileSync(file);
    const after = lstatSync(path, { bigint: true });
    if (after.dev !== before.dev || after.ino !== before.ino || after.ctimeNs !== before.ctimeNs || BigInt(raw.length) !== before.size)
      throw Error("changed approval file");
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(raw), id: [path, before.dev, before.ino].join("|") };
  } finally { closeSync(file); }
}

export function proofText(root: string, name: string) {
  if (!/^claude-(?:init|resume|sync|synced|start|file-note|handoff|retry|publish|reconcile|update|retry-feature)\.json$|^claude-note\.md$/.test(name)) throw Error("unknown QA file");
  return load(join(root, name), 1024 * 1024).text;
}

export function validInit(input: unknown, caller: ClaudeEntryReceipt) {
  if (!isRecord(input) || input.type !== "system" || input.subtype !== "init" || input.session_id !== caller.ref.id
    || input.cwd !== caller.cwd || !Array.isArray(input.plugins)) return false;
  const { root, version } = caller.assetsAtEntry;
  const plugins = input.plugins.filter(p => isRecord(p) && (p.name === "spec-driven" || p.path === root));
  const [plugin] = plugins;
  return plugins.length === 1 && isRecord(plugin) && plugin.name === "spec-driven" && plugin.path === root
    && plugin.version === version && plugin.source === "spec-driven@inline";
}

export function assistantText(row: Row) {
  if (row.type !== "assistant" || !isRecord(row.message) || row.message.role !== "assistant" || !Array.isArray(row.message.content)) return;
  const [text] = row.message.content;
  if (row.message.content.length === 1 && isRecord(text) && text.type === "text" && typeof text.text === "string") return text.text;
}

export function readSdkLog(home: string, caller: ClaudeEntryReceipt) {
  const { cwd, ref: { id } } = caller;
  if (!uuid(id)) return;
  const projects = join(home, "projects");
  if (realpathSync.native(projects) !== projects) return;
  const files = readdirSync(projects, { withFileTypes: true }).flatMap(folder => {
    const path = join(projects, folder.name, id + ".jsonl");
    return folder.isDirectory() && lstatSync(path, { throwIfNoEntry: false }) ? [path] : [];
  });
  if (files.length !== 1) return;
  return load(files[0]!, 32 * 1024 * 1024);
}

export function readStream(home: string, caller: ClaudeEntryReceipt): Stream | undefined {
  const file = readSdkLog(home, caller);
  if (!file) return;
  const { cwd, ref: { id } } = caller;
  const turns: Turn[] = [];
  const ids = new Set<string>();
  if (!file.text.endsWith("\n")) return;
  for (const line of file.text.slice(0, -1).split("\n")) {
    const row = parseJson(line);
    if (!isRecord(row)) return;
    if (row.type !== "user" && row.type !== "assistant") continue;
    if (row.sessionId !== id || row.cwd !== cwd || row.isSidechain !== false || row.isMeta || row.isSynthetic
      || !isRecord(row.message) || row.message.role !== row.type || !uuid(row.uuid) || ids.has(row.uuid)) return;
    ids.add(row.uuid);
    const content = row.message.content;
    const current = turns.at(-1);
    if (row.type === "user" && typeof content === "string") {
      if (row.entrypoint !== "sdk-cli" || row.promptSource !== "sdk" || row.turnOrigin !== "sdk" || row.rowSource !== "local"
        || !content.trim() || (current && !current.final)) return;
      turns.push({ id: row.uuid, text: content, events: new Map() });
    } else if (row.type === "assistant") {
      if (!current || !Array.isArray(content)) return;
      current.events.set(row.uuid, row);
      current.final = assistantText(row) ? row.uuid : undefined;
    } else if (!Array.isArray(content) || !content.every(c => isRecord(c) && c.type === "tool_result")) return;
  }
  const current = turns.at(-1);
  if (current && !current.final) return { current, prior: turns.at(-2), turns, file: file.id };
}

export function user(row: unknown, text: string, session: string) {
  return isRecord(row) && row.type === "user" && (row.session_id === undefined || row.session_id === session)
    && isRecord(row.message) && row.message.role === "user" && row.message.content === text;
}

export function tool(row: unknown) {
  if (!isRecord(row) || row.type !== "assistant" || !isRecord(row.message)
    || row.message.role !== "assistant" || !Array.isArray(row.message.content)) return;
  const uses = row.message.content.filter(c => isRecord(c) && c.type === "tool_use");
  const [use] = uses;
  if (uses.length === 1 && isRecord(use) && use.name === "Bash" && typeof use.id === "string" && !!use.id
    && isRecord(use.input) && typeof use.input.command === "string" && !!use.input.command) return [use.id, use.input.command];
}

export function explicitGrant(input: unknown, session: string, action: Action, head: string, request: string, question: string, stream: Stream) {
  const { current, prior } = stream;
  if (!isRecord(input) || Object.keys(input).length !== 8 || input.approved !== true || input.action !== action || input.head !== head
    || !prior || prior.text !== request || current.text !== answer[action]
    || !user(input.request, request, session) || !user(input.reply, current.text, session)) return false;
  const { assistant, result, tool: call } = input;
  if (!isRecord(assistant) || !isRecord(result) || !isRecord(call) || assistant.session_id !== session || result.session_id !== session
    || call.session_id !== session || !uuid(call.uuid) || !uuid(assistant.uuid) || prior.final !== assistant.uuid
    || result.type !== "result" || result.is_error === true || result.result !== question || assistantText(assistant) !== question) return false;
  const recorded = prior.events.get(assistant.uuid);
  const issued = tool(call);
  const observed = tool(prior.events.get(call.uuid));
  return !!recorded && assistantText(recorded) === question && !!issued && !!observed && issued[0] === observed[0] && issued[1] === observed[1];
}
