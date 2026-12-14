import { unloadedReport } from "./review-history";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { sameSession, sameSource } from "../identity";
import type { CodexSource } from "../sessions";
import { codexSession, PAGE_SIZE } from "./decode";
import type { ManagedReviewBinding } from "./managed-review-binding";
import { verifyPickup } from "./pickup-native";
import type { ProbeRpc } from "./probe-rpc";
import { confirmDelivery } from "./review-delivery";
import type { ReviewerSeat, ReviewPanel, SpecialistOutcome } from "./reviewer-receipts";

type Method = "thread/read" | "thread/turns/list" | "thread/items/list";
export interface ReviewerReads {
  readonly source: CodexSource;
  request(method: Method, params: Record<string, unknown>): Promise<Result<unknown>>;
}

type Selected = ReviewerSeat & { delegate: NonNullable<ReviewerSeat["delegate"]> };

function requireEvidence(valid: unknown): asserts valid {
  if (!valid) throw Error("Inconsistent reviewer receipt");
}

function token(s: unknown): s is string {
  return typeof s === "string" && terminalWord(s) && s.trim() === s;
}

async function owner(rpc: ProbeRpc, panel: ReviewPanel) {
  const pickup = await verifyPickup(rpc, panel.pickup, "orient");
  requireEvidence(pickup.ok && pickup.value === panel.pickup.orientation);
}

async function snapshot(rpc: ProbeRpc, panel: ReviewPanel, { delegate: { session, turn, delivery } }: Selected) {
  const threadId = session.id;
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  requireEvidence(read.ok && isRecord(read.value));
  const thread = read.value.thread;
  requireEvidence(isRecord(thread) && thread.threadSource === "subagent"
    && thread.forkedFromId === null && thread.attachedToThreadId == null);
  const s = codexSession(read.value, threadId, LOCAL_CODEX, new Date().toISOString());
  const unloaded = !!delivery && unloadedReport(thread, threadId, panel.pickup);
  requireEvidence(unloaded || (s.ok && s.value.cwd === panel.pickup.cwd && !s.value.attention
    && s.value.parent && sameSession(s.value.parent, panel.owner)));

  const list = await rpc.request("thread/turns/list", { threadId, limit: 2, sortDirection: "desc" });
  requireEvidence(list.ok && isRecord(list.value) && list.value.nextCursor === null);
  const { data } = list.value;
  requireEvidence(Array.isArray(data) && data.length === 1 && isRecord(data[0]) && data[0].id === turn);
  const { status } = data[0];
  if (unloaded) {
    requireEvidence(status === "completed" && panel.owner.id === panel.pickup.successor && typeof thread.updatedAt === "number");
    return { status, changedAt: new Date(thread.updatedAt * 1000).toISOString() };
  }
  requireEvidence(s.ok && (status === "inProgress") === (s.value.status === "busy"));
  return { status, changedAt: s.value.changedAt };
}

function assignment(content: unknown, prompt: string) {
  requireEvidence(Array.isArray(content) && content.length === 1 && isRecord(content[0]));
  const [input] = content;
  requireEvidence(input.type === "text" && input.text === prompt);
  for (const spans of [input.text_elements, input.textElements]) {
    requireEvidence(spans === undefined || (Array.isArray(spans) && !spans.length));
  }
}

async function report(rpc: ProbeRpc, seat: Selected, prompt: string) {
  const { session, turn } = seat.delegate;
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let final: string | undefined;
  let cursor: string | undefined;
  do {
    const page = await rpc.request("thread/items/list", {
      threadId: session.id, turnId: turn, limit: PAGE_SIZE, sortDirection: "asc", ...(cursor && { cursor }),
    });
    requireEvidence(page.ok && isRecord(page.value));
    const { data, nextCursor } = page.value;
    requireEvidence(Array.isArray(data) && data.length && data.length <= PAGE_SIZE);
    for (const row of data) {
      requireEvidence(isRecord(row) && row.turnId === turn && isRecord(row.item) && final === undefined);
      const { item } = row;
      requireEvidence(token(item.id) && !ids.has(item.id) && token(item.type));
      if (!ids.size) {
        requireEvidence(item.type === "userMessage");
        assignment(item.content, prompt);
      } else requireEvidence(item.type !== "userMessage");
      ids.add(item.id);
      if (item.type === "agentMessage") {
        requireEvidence(typeof item.text === "string");
        if (item.phase === "final_answer") final = item.text;
        else requireEvidence(item.phase === "commentary");
      }
    }
    if (nextCursor === null) return final;
    requireEvidence(token(nextCursor) && !cursors.has(nextCursor));
    cursors.add(nextCursor);
    cursor = nextCursor;
  } while (cursor);
}

export function verdict(text: string) {
  requireEvidence(!text.includes("\0") && text.match(/verdict\s*:/gi)?.length === 1);
  const lines = text.split(/\r?\n/);
  const heading = lines.indexOf("## Overall assessment");
  requireEvidence(heading !== -1 && lines.lastIndexOf("## Overall assessment") === heading);
  const first = lines.slice(heading + 1).find(line => !/^[ \t]*$/.test(line));
  const rendered = Bun.markdown.render(text, {
    heading: (body, meta) => meta.level === 2 && body === "Overall assessment" ? "\0assessment\0" : "\n",
    listItem: (body, meta) => !meta.depth && !meta.ordered && meta.checked === undefined ? "\0" + body + "\0" : "\n",
    blockquote: () => "\n", code: () => "\n", strikethrough: () => "\n", image: () => "\n",
  });
  for (const value of ["sound", "fix-then-proceed", "rethink"] as const) {
    if (rendered.includes("\0assessment\0\0verdict: " + value + "\0")
      && first === "- verdict: " + value) return value;
  }
  throw Error("No unambiguous specialist verdict");
}

function outcome({ role, delegate }: Selected, status: unknown, final?: string): SpecialistOutcome {
  if (delegate.timedOut) {
    requireEvidence((status === "interrupted" || status === "inProgress") && final === undefined);
    return { role, gap: "timeout" };
  }
  if (status === "failed" || status === "interrupted") return { role, gap: "failed" };
  requireEvidence(status === "completed");
  if (final === undefined) return { role, gap: "idle" };
  if (!final.trim()) return { role, gap: "empty" };
  return { role, verdict: verdict(final) };
}

async function inspect(rpc: ProbeRpc, panel: ReviewPanel, prompt: (seat: Selected) => string, binding?: ManagedReviewBinding) {
  await owner(rpc, panel);
  const results: SpecialistOutcome[] = [];
  const checks: Array<() => Promise<void>> = [];
  for (const { role, path, delegate } of panel.seats) {
    if (!delegate) {
      results.push({ role, gap: "missing" });
      continue;
    }
    const selected = { role, path, delegate };
    const initial = await snapshot(rpc, panel, selected);
    let final;
    if (delegate.delivery) {
      const { delivery } = delegate;
      requireEvidence(!delegate.timedOut && initial.status === "completed" && delivery.turn === delegate.turn
        && delivery.seat === role.replaceAll("-", "_"));
      await confirmDelivery(rpc, binding ?? panel.pickup, delegate.session.id, prompt(selected), delivery);
      final = delivery.text;
    } else final = await report(rpc, selected, prompt(selected));
    results.push(outcome(selected, initial.status, final));
    checks.push(async () => requireEvidence(isDeepStrictEqual(initial, await snapshot(rpc, panel, selected))));
  }
  for (const check of checks) await check();
  await owner(rpc, panel);
  return results;
}

export async function readPanel(reads: ReviewerReads, panel: ReviewPanel, prompt: (seat: Selected) => string, binding?: ManagedReviewBinding) {
  const timeout = AbortSignal.timeout(10_000);
  const deadline = Promise.withResolvers<never>();
  const abort = () => deadline.reject(Error("Reviewer observation timed out"));
  timeout.addEventListener("abort", abort, { once: true });
  let remaining = 64;
  const rpc: ProbeRpc = {
    close() {},
    async request(method, params) {
      requireEvidence(method === "thread/read" || method === "thread/turns/list" || method === "thread/items/list");
      requireEvidence(remaining-- > 0 && !timeout.aborted && sameSource(reads.source, panel.owner.source));
      const result = await reads.request(method, params);
      requireEvidence(!timeout.aborted && sameSource(reads.source, panel.owner.source));
      return result;
    },
  };
  try {
    return await Promise.race([inspect(rpc, panel, prompt, binding), deadline.promise]);
  } finally {
    timeout.removeEventListener("abort", abort);
  }
}
