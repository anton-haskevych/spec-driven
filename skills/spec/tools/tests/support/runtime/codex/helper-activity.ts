import { isRecord } from "../../../../core/frontmatter";
import { workerToken } from "../../../../runtime/codex/worker-pages";

type Row = Record<string, unknown>;
export interface HelperActivity {
  thread: string;
  path: string;
  model: string;
  effort: string | null;
  start: string;
  end: string;
}

// Callers supply chronological items. A wait may list no recipients and
// cannot establish any helper identity on its own.
export function helperActivity(items: readonly Row[]) {
  const helpers = new Map<string, HelperActivity>();
  const paths = new Set<string>();
  const events = new Set<string>();
  for (const item of items) {
    if (item.type !== "subAgentActivity") continue;
    const { id, agentThreadId: thread, agentPath: path, model, reasoningEffort: effort } = item;
    if (!workerToken(id) || events.has(id) || !workerToken(thread) || !workerToken(path)) return;
    events.add(id);
    if (item.kind === "started") {
      if (helpers.has(thread) || paths.has(path) || !workerToken(model) || !(effort === null || workerToken(effort))) return;
      paths.add(path);
      helpers.set(thread, { thread, path, model, effort, start: id, end: "" });
    } else {
      const helper = helpers.get(thread);
      if (item.kind !== "completed" || !helper || helper.end || helper.path !== path
        || (model !== null && model !== helper.model) || (effort !== null && effort !== helper.effort)) return;
      helper.end = id;
    }
  }
  if ([...helpers.values()].some(helper => !helper.end)) return;
  if (helpers.size && items.some(item => item.type === "collabAgentToolCall" && item.tool !== "wait")) return;
  return helpers;
}

export function activityChild(helper: HelperActivity, row: Row, parent: string) {
  return row.sessionId === parent && directReview(helper, row, parent);
}

export function directReview(helper: HelperActivity, row: Row, parent: string) {
  const sub = isRecord(row.source) && row.source.subAgent;
  const spawn = isRecord(sub) && sub.thread_spawn;
  return row.id === helper.thread && row.parentThreadId === parent
    && row.ephemeral === false && row.attachedToThreadId == null && row.threadSource === "subagent"
    && row.model === helper.model && row.reasoningEffort === helper.effort
    && isRecord(spawn) && spawn.parent_thread_id === parent && spawn.agent_path === helper.path && spawn.depth === 1
    && row.agentNickname === spawn.agent_nickname && row.agentRole === spawn.agent_role;
}

export function reviewHistory(items: readonly Row[]) {
  const final = items.at(-1);
  return final?.type === "agentMessage" && final.phase === "final_answer" && typeof final.text === "string" && !!final.text.trim()
    && items.every(item => workerToken(item.id)) && new Set(items.map(item => item.id)).size === items.length
    && items.slice(0, -1).every(item => item.type === "reasoning" || (item.type === "agentMessage" && item.phase === "commentary"));
}
