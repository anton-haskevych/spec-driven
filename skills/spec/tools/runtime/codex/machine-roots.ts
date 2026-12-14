import { closeSync, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { identity } from "../../core/writer-instance";

export interface NativeStart { thread: string; turn: string; rollout: string; offset: number }

export function nativeStart(row: unknown): row is NativeStart {
  return isRecord(row) && typeof row.thread === "string" && /^[\w-]+$/.test(row.thread)
    && typeof row.turn === "string" && /^[\w-]+$/.test(row.turn) && typeof row.rollout === "string"
    && typeof row.offset === "number" && row.offset > 0 && Number.isSafeInteger(row.offset);
}

function metadata(file: number, offset: number) {
  const bytes = Buffer.alloc(offset ? 8192 : 131072);
  const read = readSync(file, bytes, 0, bytes.length, offset ? offset - 1 : 0);
  const begin = offset ? 1 : 0;
  const end = bytes.subarray(0, read).indexOf(10, begin);
  if (end < 0 || (offset && bytes[0] !== 10)) return;
  const row = parseJson(bytes.toString("utf8", begin, end));
  if (isRecord(row) && isRecord(row.payload)) return { type: row.type, payload: row.payload };
}

// These two native records corroborate an independently assigned root. They never
// establish liveness or release a slot. Append-only activity does not change identity.
export function rootEvidence(directory: string, start: NativeStart, cwd?: string) {
  const { thread, turn, rollout, offset } = start;
  const sessions = join(directory, "../..", ".codex", "sessions");
  const path = relative(sessions, rollout);
  if (!/^\d{4}\/\d{2}\/\d{2}\/rollout-[^/]+\.jsonl$/.test(path) || !path.endsWith("-" + thread + ".jsonl")
    || realpathSync.native(rollout) !== rollout) return;
  const file = openSync(rollout, "r");
  try {
    const stat = fstatSync(file, { bigint: true });
    if (!stat.isFile() || Number(stat.uid) !== process.getuid?.()) return;
    const root = metadata(file, 0);
    const event = metadata(file, offset);
    const data = root?.payload;
    if (root?.type !== "session_meta" || !data || data.id !== thread || (cwd && data.cwd !== cwd)
      || !["exec", "cli", "vscode"].includes(String(data.source)) || data.forked_from_id || data.parent_thread_id
      || event?.type !== "event_msg" || event.payload.type !== "task_started" || event.payload.turn_id !== turn) return;
    return identity(stat).slice(0, 3);
  } finally { closeSync(file); }
}
