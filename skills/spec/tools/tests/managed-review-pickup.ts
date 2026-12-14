import { realpathSync } from "node:fs";
import { sep } from "node:path";
import { isRecord } from "../core/frontmatter";
import { systemAsyncRunner, type AsyncRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { codexSession, nativeRoot } from "../runtime/codex/decode";
import { ManagedReviewBinding, reviewToken } from "../runtime/codex/managed-review-binding";
import type { ConfirmedReviewer, ManagedReviewResultAuthority } from "../runtime/codex/managed-review-result";
import { managedReviewRpc } from "../runtime/codex/managed-review-result-panel";
import { brief, connectPickup, verifyPickup } from "../runtime/codex/pickup-native";
import { localDaemon } from "../runtime/codex/probe";
import { completeItems } from "../runtime/codex/review-delivery";
import { history, requireEvidence } from "../runtime/codex/review-history";
import type { ReviewerReads } from "../runtime/codex/reviewer-receipts-native";
import { scanLoaded } from "../runtime/codex/scan";

export type Acknowledgement = { threadId: string; turnId: string };
const missing = { ok: false, reason: "Cannot verify the original Codex receiver. Preserve the pilot." } as const;

// A controller acknowledgement selects the only candidate. Never discover a
// substitute by matching prompt text, or accept a supplied transcript as proof.
export async function observePickup(authority: ManagedReviewResultAuthority["invitation"], after: number,
  { threadId, turnId }: Acknowledgement, runner: AsyncRunner = systemAsyncRunner) {
  requireEvidence(!process.env.CODEX_HOME && reviewToken(threadId) && reviewToken(turnId));
  const decision = await authority.read();
  requireEvidence(decision.ok);
  const invitation = structuredClone(decision.value);
  const { cwd, spec } = invitation.scope.publication;
  const daemon = await localDaemon(runner);
  requireEvidence(daemon.ok);
  const connected = await connectPickup(daemon.value.socketPath);
  requireEvidence(connected.ok);
  const socket = connected.value;
  try {
    const reads: ReviewerReads = { source: LOCAL_CODEX, request(method, params) {
      if (method !== "thread/read" && method !== "thread/turns/list" && method !== "thread/items/list") return Promise.resolve(missing);
      return socket.request(method, params);
    } };
    const rpc = managedReviewRpc(reads);
    const scan = await scanLoaded(socket, LOCAL_CODEX, new Date().toISOString());
    requireEvidence(!scan.reason && scan.snapshot.sessions.some(s => s.ref.id === threadId && s.cwd === cwd
      && s.status === "busy" && !s.attention && !s.parent));
    for (const session of scan.snapshot.sessions) {
      if (session.ref.id === threadId) continue;
      const path = realpathSync.native(session.cwd);
      requireEvidence(path !== cwd && !path.startsWith(cwd + sep));
    }

    const value: ConfirmedReviewer = { invitation, reviewer: { source: LOCAL_CODEX, id: threadId }, firstTurn: turnId };
    let created: number | undefined;
    const identity: ManagedReviewResultAuthority["confirmed"] = async () => {
      const root = await rpc.request("thread/read", { threadId, includeTurns: false });
      if (!root.ok || !isRecord(root.value) || !isRecord(root.value.thread)) return missing;
      const thread = root.value.thread;
      const at = thread.createdAt;
      const session = codexSession(root.value, threadId, LOCAL_CODEX, new Date().toISOString());
      if (!nativeRoot(thread) || !session.ok || session.value.cwd !== cwd || session.value.attention
        || typeof at !== "number" || !Number.isSafeInteger(at) || at <= after || at > Date.now() / 1000
        || (created !== undefined && at !== created)) return missing;
      created = at;
      const first = await rpc.request("thread/turns/list", { threadId, sortDirection: "asc", limit: 1 });
      if (!first.ok || !isRecord(first.value) || !Array.isArray(first.value.data) || first.value.data.length !== 1) return missing;
      const [row] = first.value.data;
      return isRecord(row) && row.id === turnId && (row.status === "inProgress" || row.status === "completed")
        ? { ok: true, value: structuredClone(value) } : missing;
    };
    const binding = await ManagedReviewBinding.read(spec, { reads, invitation: authority, confirmed: identity });
    requireEvidence(binding);
    const { pickup } = binding.scope;
    const confirmed: ManagedReviewResultAuthority["confirmed"] = async () => {
      const verified = await verifyPickup(rpc, pickup, "orient");
      return verified.ok && verified.value === turnId ? identity() : missing;
    };
    requireEvidence((await confirmed()).ok);
    const [turn, ...extra] = await history(rpc, pickup, threadId, "owner");
    requireEvidence(turn && !extra.length && turn.id === turnId && turn.input === brief(pickup)
      && turn.status === "inProgress" && turn.final === undefined);
    await completeItems(rpc, threadId, turn);
    const latest = await localDaemon(runner);
    requireEvidence(latest.ok && latest.value.socketPath === daemon.value.socketPath && !process.env.CODEX_HOME);
    return { reads, confirmed, pickup, close: socket.close };
  } catch (error) {
    socket.close();
    throw error;
  }
}
