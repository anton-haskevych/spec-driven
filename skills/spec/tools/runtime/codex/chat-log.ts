import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { lastInTail, WHOLE_FILE, type TailReader } from "../../sessions/usage";
import type { ProbeRpc } from "./probe-rpc";

// The log Codex keeps of a thread, one row per line. Only what its server doesn't answer about a thread of another server is
// read here.

export async function logOf(rpc: ProbeRpc, threadId: string): Promise<string> {
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!read.ok) throw Error(read.reason);
  const thread = isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || thread.id !== threadId || typeof thread.path !== "string") throw Error("Codex names no log of this thread");
  return thread.path;
}

export interface LogSize {
  tokens?: number;
  window?: number;
  // Codex counts from 0 after it summarized a chat, and at no other time.
  isSummarized?: true;
}

export const chatSize = (read: TailReader): LogSize => lastInTail(read, sizeOf) ?? {};

function sizeOf(line: string): LogSize | undefined {
  const event = eventOf(line, "token_count");
  if (!isRecord(event?.info) || !isRecord(event.info.last_token_usage)) return undefined;
  const { last_token_usage: { input_tokens: tokens }, model_context_window: window } = event.info;
  if (typeof tokens !== "number") return undefined;
  return { tokens, ...(typeof window === "number" && { window }), ...(tokens === 0 && { isSummarized: true }) };
}

// As `thread/settings/update` takes them.
export interface Rights { approvalPolicy: string; approvalsReviewer: string; permissions: ":danger-full-access" }

// Those that were seen to hold in another server of Codex. A sandbox with folders of its own came back as full access. And a
// chat in a sandbox can't write to the hub, so it runs no crew.
const POLICIES = ["never", "on-request"], REVIEWERS = ["user", "auto_review"];

export function rightsInLog(read: TailReader): Result<Rights> {
  const row = lastInTail(read, rightsRow, WHOLE_FILE);
  if (!row) return { ok: false, reason: "its log doesn't say" };
  const { approval_policy: approvalPolicy, approvals_reviewer: approvalsReviewer, permission_profile: profile } = row;
  if (!isRecord(profile) || profile.type !== "disabled") return { ok: false, reason: "it works in a sandbox, and Codex doesn't keep every sandbox for the next chat" };
  if (typeof approvalPolicy !== "string" || !POLICIES.includes(approvalPolicy) || typeof approvalsReviewer !== "string" || !REVIEWERS.includes(approvalsReviewer))
    return { ok: false, reason: "nobody has tried whether its approval settings hold in the next chat" };
  return { ok: true, value: { approvalPolicy, approvalsReviewer, permissions: ":danger-full-access" } };
}

function rightsRow(line: string): Record<string, unknown> | undefined {
  const row = line.includes('"turn_context"') ? parseJson(line) : undefined;
  if (isRecord(row) && row.type === "turn_context" && isRecord(row.payload)) return row.payload;
  const event = eventOf(line, "thread_settings_applied");
  return isRecord(event?.thread_settings) ? event.thread_settings : undefined;
}

const TURN = { task_started: true, task_complete: false, turn_aborted: false };

// The daemon can't tell for a thread that Desktop runs.
export const turnRuns = (read: TailReader): boolean =>
  lastInTail(read, (line) => Object.entries(TURN).find(([type]) => eventOf(line, type))?.[1], WHOLE_FILE) ?? false;

function eventOf(line: string, type: string): Record<string, unknown> | undefined {
  const row = line.includes(`"${type}"`) ? parseJson(line) : undefined;
  return isRecord(row) && row.type === "event_msg" && isRecord(row.payload) && row.payload.type === type ? row.payload : undefined;
}
