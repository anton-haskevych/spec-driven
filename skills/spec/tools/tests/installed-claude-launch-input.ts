import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { tool, uuid } from "./installed-claude-file-stream";

type Expected = { cwd: string; sessionId: string; prompt: string; pluginRoot: string; command: string };

// The SDK expands a selected skill into an invocation and its linked companion.
// Only the marked receipt test can recognize this pair. It grants no approval.
export function launchInput(text: string, expected: Expected) {
  const { cwd, sessionId, prompt, pluginRoot, command } = expected;
  if (prompt !== "/spec-driven:spec execute alpha 1" || !text.endsWith("\n")) return;
  const ids = new Set<string>();
  const rows = [];
  for (const line of text.slice(0, -1).split("\n")) {
    const row = parseJson(line);
    if (!isRecord(row)) return;
    if (row.type !== "user" && row.type !== "assistant") continue;
    if (row.cwd !== cwd || row.sessionId !== sessionId || row.isSidechain !== false || row.entrypoint !== "sdk-cli"
      || row.isSynthetic || row.isCompactSummary || row.isVisibleInTranscriptOnly || row.userType !== "external"
      || !uuid(row.uuid) || ids.has(row.uuid) || !isRecord(row.message) || row.message.role !== row.type) return;
    ids.add(row.uuid);
    rows.push({ row, content: row.message.content, id: row.uuid });
  }
  const [first, companion, ...responses] = rows;
  if (!first || !companion || !responses.length) return;
  const a = first.row;
  const b = companion.row;
  const name = "spec-driven:spec";
  const invocation = [
    `<command-message>${name}</command-message>`,
    `<command-name>/${name}</command-name>`,
    "<command-args>execute alpha 1</command-args>",
  ].join("\n");
  if (a.type !== "user" || a.parentUuid !== null || a.turnOrigin !== "sdk" || a.rowSource !== "local"
    || "promptSource" in a || "isMeta" in a || "turnCompanion" in a || "sourceToolAssistantUUID" in a
    || !uuid(a.promptId) || a.turnPromptId !== a.promptId || first.content !== invocation
    || !isDeepStrictEqual(a.turnPosition, { promptIndex: 0, turnIndex: 1 })) return;
  if (b.type !== "user" || b.parentUuid !== first.id || b.rowSource !== "local" || b.promptId !== a.promptId
    || b.isMeta !== true || b.turnCompanion !== true || "turnPosition" in b || "turnOrigin" in b || "turnPromptId" in b
    || !Array.isArray(companion.content) || companion.content.length !== 1) return;
  const [body] = companion.content;
  if (!isRecord(body) || body.type !== "text" || typeof body.text !== "string"
    || !body.text.startsWith("Base directory for this skill: " + join(pluginRoot, "skills/spec") + "\n\n# /spec — ")) return;
  const last = responses.at(-1)!;
  for (const { row, content } of responses) {
    if (row.type !== "assistant" || row.isMeta || !Array.isArray(content)
      || content.some(block => !isRecord(block) || typeof block.type !== "string" || !["thinking", "redacted_thinking", "tool_use"].includes(block.type)
        || (block.type === "tool_use" && row !== last.row))) return;
  }
  const call = tool(last.row);
  if (call?.[1] !== command) return;
  return { firstTurn: first.id, companion: companion.id, promptId: a.promptId, body: body.text, tool: last.id, call };
}
