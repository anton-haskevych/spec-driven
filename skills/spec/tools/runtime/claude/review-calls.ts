import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { reviewToken } from "../codex/managed-review-binding";
import { requireEvidence } from "../codex/review-history";

export interface ClaudeAgentCall {
  id: string;
  message: string;
  input: unknown;
  report?: { agent: string; text: string };
}

export function reviewCalls() {
  const calls: ClaudeAgentCall[] = [];
  const tools = new Map<string, ClaudeAgentCall | null>();
  const pending = new Set<string>();
  const answered = new Set<string>();
  function observe(row: Record<string, unknown>) {
    const { message, toolUseResult } = row;
    requireEvidence(isRecord(message) && Array.isArray(message.content) && !row.isSynthetic
      && !row.isMeta && !row.isApiErrorMessage && !row.isVisibleInTranscriptOnly && message.model !== "<synthetic>");
    for (const block of message.content) {
      requireEvidence(isRecord(block));
      if (block.type === "tool_use") {
        const { id, name, input } = block;
        requireEvidence(typeof id === "string" && reviewToken(id) && !tools.has(id));
        if (name === "Read" || name === "Glob" || name === "Grep") {
          tools.set(id, null);
          continue;
        }
        requireEvidence(name === "Agent" && typeof message.id === "string" && reviewToken(message.id) && !answered.has(message.id)
          && (!pending.size || calls.at(-1)?.message === message.id));
        const call = { id, message: message.id, input };
        tools.set(id, call);
        pending.add(id);
        calls.push(call);
      } else if (block.type === "tool_result") {
        const id = block.tool_use_id;
        requireEvidence(typeof id === "string" && tools.has(id));
        const call = tools.get(id);
        if (!call) continue;
        requireEvidence(pending.delete(id) && !block.is_error && isRecord(toolUseResult)
          && toolUseResult.status === "completed" && typeof toolUseResult.agentId === "string"
          && reviewToken(toolUseResult.agentId) && isDeepStrictEqual(block.content, toolUseResult.content)
          && Array.isArray(block.content) && block.content.length === 1);
        const [report] = block.content;
        requireEvidence(isRecord(report) && report.type === "text" && typeof report.text === "string" && report.text.trim());
        answered.add(call.message);
        call.report = { agent: toolUseResult.agentId, text: report.text };
      }
    }
  }
  return { calls, observe };
}
