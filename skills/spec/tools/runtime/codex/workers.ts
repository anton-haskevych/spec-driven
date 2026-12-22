import { systemAsyncRunner } from "../../core/run";
import type { CodexFacts } from "../liveness";
import type { CodexRef } from "../worker-readings";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import { codexFacts } from "./worker-status";

export async function readCodexWorkers(refs: readonly CodexRef[]): Promise<CodexFacts[]> {
  const unread = (reason: string) => refs.map((): CodexFacts => ({ runtime: "codex", turn: { unread: "cannot reach Codex: " + reason } }));
  const daemon = await localDaemon(systemAsyncRunner);
  if (!daemon.ok) return unread(daemon.reason);
  const connection = await connectPickup(daemon.value.socketPath);
  if (!connection.ok) return unread(connection.reason);
  try {
    return await codexFacts(connection.value, refs);
  } finally { connection.value.close(); }
}
