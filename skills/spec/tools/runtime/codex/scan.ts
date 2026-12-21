import type { CodexSource, RuntimeSession, SessionSnapshot } from "../sessions";
import { isRecord } from "../../core/frontmatter";
import { loadedSession, nativeRoot, loadedPage, PAGE_SIZE } from "./decode";
import type { ReadOnlyRpc } from "./transport";

const MAX_PAGES = 20;
const MAX_THREADS = 200;

export interface ScanResult {
  snapshot: SessionSnapshot;
  pages: number;
  reason?: string;
}

type BeginRead = (id: string) => ((value: unknown) => void) | undefined;

export async function readSession(rpc: ReadOnlyRpc, source: CodexSource, id: string, observedAt: string, begin?: BeginRead) {
  const unloaded = begin?.(id);
  const read = await rpc.request("thread/read", { threadId: id, includeTurns: false });
  if (!read.ok) return read;
  const session = loadedSession(read.value, id, source, observedAt);
  if (!session.ok) return { ok: false as const, reason: session.reason + " · thread " + id };
  if (session.value && (!isRecord(read.value) || !isRecord(read.value.thread) || !nativeRoot(read.value.thread))) session.value.nonRoot = true;
  if (!session.value) unloaded?.(read.value);
  return session;
}

export async function scanLoaded(rpc: ReadOnlyRpc, source: CodexSource, observedAt: string, deadline = AbortSignal.timeout(10_000), begin?: BeginRead): Promise<ScanResult> {
  const sessions: RuntimeSession[] = [];
  const cursors = new Set<string>();
  const ids = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;
  const failed = (reason: string): ScanResult => ({ snapshot: { sessions, coverage: [{ source, state: "unavailable", reason }] }, pages, reason });
  do {
    if (deadline.aborted || pages >= MAX_PAGES) return failed("Codex discovery budget exhausted");
    const response = await rpc.request("thread/loaded/list", { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) });
    pages++;
    if (deadline.aborted) return failed("Codex discovery budget exhausted");
    if (!response.ok) return failed(response.reason);
    const page = loadedPage(response.value);
    if (!page.ok) return failed(page.reason);
    for (const id of page.value.ids) {
      if (ids.has(id)) return failed("Codex loaded thread ID repeated");
      if (deadline.aborted || ids.size >= MAX_THREADS) return failed("Codex discovery budget exhausted");
      ids.add(id);
      const session = await readSession(rpc, source, id, observedAt, begin);
      if (deadline.aborted) return failed("Codex discovery budget exhausted");
      if (!session.ok) return failed(session.reason);
      if (session.value) sessions.push(session.value);
    }
    cursor = page.value.next;
    if (cursor && cursors.has(cursor)) return failed("Codex pagination cursor repeated");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { snapshot: { sessions, coverage: [{ source, state: "complete" }] }, pages };
}
