import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { bindPlanningAuthor, type AuthorDeps } from "./author-bridge";
import { codexSession, nativeRoot, PAGE_SIZE } from "./decode";
import { readCodexInstallation } from "./installation";
import type { PlanningTransition } from "./planning-transition";
import { authorWindow, readTurn } from "./review-history";
import { planningTimeline } from "./planning-presentation";
import { selectedSkill } from "./writer-selection";

function token(id: unknown): id is string {
  return typeof id === "string" && terminalWord(id) && id.trim() === id;
}

export async function planningSelection(input: PlanningTransition, host: AuthorDeps, mode: "idea" | "prep", replies: number | { firstTurn: string }) {
  const bound = await bindPlanningAuthor(input, [], host);
  if (!bound.ok) return;
  const { endpoint, scope } = bound.value;
  const { author, cwd, root, revision, spec } = scope;
  if (realpathSync(join(import.meta.dir, "../../../../..")) !== root) return;
  const connection = await host.connectAuthor(endpoint);
  if (!connection.ok) return;
  const rpc = connection.value;
  try {
    const threadId = author.id;
    const read = await rpc.request("thread/read", { threadId, includeTurns: true });
    if (!read.ok || !isRecord(read.value) || !isRecord(read.value.thread)) return;
    const thread = read.value.thread;
    const session = codexSession(read.value, threadId, LOCAL_CODEX, host.now());
    if (!nativeRoot(thread) || !session.ok || session.value.cwd !== cwd || session.value.status !== "busy"
      || session.value.attention || !Array.isArray(thread.turns)) return;
    const priorIndex = typeof replies === "number" ? undefined
      : thread.turns.findIndex(turn => isRecord(turn) && turn.id === replies.firstTurn);
    if (priorIndex === -1) return;
    const count = typeof replies === "number" ? authorWindow(thread.turns) : thread.turns.length - priorIndex!;
    if (!count || count > PAGE_SIZE || (typeof replies !== "number" && count < 4)) return;
    const selected = thread.turns.at(-count);
    if (!isRecord(selected) || !Array.isArray(selected.items)) return;
    const [message, ...other] = selected.items;
    if (!isRecord(message) || message.type !== "userMessage" || !token(message.id)
      || other.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)
      || !Array.isArray(message.content) || message.content.length !== 2) return;
    const [text] = message.content;
    if (!isRecord(text) || text.type !== "text" || typeof text.text !== "string" || !text.text.trim()) return;
    for (const spans of [text.textElements, text.text_elements]) {
      if (spans !== undefined && (!Array.isArray(spans) || spans.length)) return;
    }
    const skillPath = selectedSkill(message.content, root);
    const canonical = skillPath === join(root, "skills/spec/SKILL.md");
    if (!canonical && skillPath !== join(root, "skills/spec-" + mode + "/SKILL.md")) return;
    const prefix = canonical ? mode + " " : "";
    if (!text.text.startsWith(prefix)) return;
    const request = text.text.slice(prefix.length);
    if (mode === "prep" ? request !== spec : !request.trim()) return;
    const installed = await readCodexInstallation({ cwd, revision, skillPath, source: LOCAL_CODEX },
      { source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params) });
    if (!installed.ok || installed.value.root !== root || installed.value.version !== host.assets.version) return;
    const latest = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit: count });
    if (!latest.ok || !isRecord(latest.value) || !Array.isArray(latest.value.data) || latest.value.data.length !== count) return;
    const window = turnWindow(thread.turns, count, { data: latest.value.data, nextCursor: latest.value.nextCursor }, typeof replies !== "number");
    if (!window) return;
    const rows = thread.turns.slice(-count);
    const timeline = planningTimeline(scope, rows.map((row, index) =>
      readTurn(row, !index || (typeof replies !== "number" && index >= 4 && row.items?.[0]?.content?.length !== 1), false)));
    if (typeof replies === "number" && timeline.turns.length !== replies + 1) return;
    return { endpoint, scope, ...window, ...timeline, request, skillPath, message: message.id, plugin: installed.value.id };
  } finally { rpc.close(); }
}

function turnWindow(rows: unknown[], count: number, latest: { data: unknown[]; nextCursor: unknown }, historical: boolean) {
  const turns: string[] = [];
  const prior: string[] = [];
  const ids = new Set<string>();
  for (const [i, turn] of rows.entries()) {
    if (!isRecord(turn) || !token(turn.id) || ids.has(turn.id)) return;
    ids.add(turn.id);
    const offset = rows.length - i - 1;
    if (offset >= count) {
      if (turn.status === "inProgress") return;
      if (offset < count + 2 && turn.status === "completed") prior.push(turn.id);
      continue;
    }
    const current = latest.data[offset];
    const interrupted = historical && i >= rows.length - count + 4 && offset > 0 && turn.status === "interrupted";
    if (!isRecord(current) || current.id !== turn.id || current.status !== turn.status
      || (!interrupted && turn.status !== (offset ? "completed" : "inProgress"))) return;
    turns.push(turn.id);
  }
  const fresh = rows.length === count && latest.nextCursor === null;
  return { turns, prior, fresh };
}
