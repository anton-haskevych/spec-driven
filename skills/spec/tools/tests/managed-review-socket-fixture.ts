import { homedir } from "node:os";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import type { AsyncRunner } from "../core/run";
import type { ConfirmedReviewer } from "../runtime/codex/managed-review-result";
import type { ReviewerReads } from "../runtime/codex/reviewer-receipts-native";

export function reviewSocket(root: string) {
  const socketPath = join(root, "review.sock");
  const methods: string[] = [];
  const daemon: AsyncRunner = { async run(argv) {
    if (argv.join(" ") !== "codex app-server daemon version") throw Error("Unexpected native command");
    const version = { status: "running", socketPath, cliVersion: "0.177.1", appServerVersion: "0.177.1" };
    return { code: 0, stdout: JSON.stringify(version), stderr: "" };
  } };
  let receiver: ConfirmedReviewer;
  let reads: ReviewerReads;
  const state = { home: join(homedir(), ".codex"), createdAt: 0, ephemeral: false, extra: [] as string[] };
  async function reply(method: string, params: Record<string, unknown>) {
    if (method === "initialize") return { codexHome: state.home };
    const id = receiver.reviewer.id;
    if (method === "thread/loaded/list") return { data: [id, ...state.extra], nextCursor: null };
    if (method !== "thread/read" && method !== "thread/turns/list" && method !== "thread/items/list")
      throw Error("Unexpected RPC");
    const result = await reads.request(method, params);
    if (!result.ok) throw Error(result.reason);
    const { value } = result;
    if (params.threadId === id && isRecord(value)) {
      if (method === "thread/read" && isRecord(value.thread)) return { thread: {
        ...value.thread, createdAt: state.createdAt, updatedAt: state.createdAt, ephemeral: state.ephemeral,
      } };
      if (method === "thread/turns/list" && Array.isArray(value.data) && value.data.length === 1)
        return { ...value, data: [{ ...value.data[0], id: receiver.firstTurn }] };
    }
    return value;
  }
  const server = Bun.serve({ unix: socketPath,
    fetch(req, server) { return server.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
    websocket: { async message(ws, raw) {
      const { method, params, id } = JSON.parse(String(raw));
      methods.push(method);
      if (id === undefined) return;
      try { ws.send(JSON.stringify({ id, result: await reply(method, params) })); }
      catch { ws.send(JSON.stringify({ id, error: { code: -1 } })); }
    } },
  });
  let close: (() => void) | undefined;
  return {
    daemon, methods, state,
    watch(owner: ConfirmedReviewer, source: ReviewerReads) {
      receiver = owner;
      reads = source;
      state.createdAt = Math.floor(Date.now() / 1000);
    },
    use(source: ReviewerReads) { reads = source; },
    retain(stop: () => void) { close = stop; },
    async stop() { close?.(); await server.stop(true); },
  };
}
