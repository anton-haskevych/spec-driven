import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../../core/result";
import { connectSocket } from "./daemon";
import type { ProbeRpc } from "./probe-rpc";

const STARTS_WITHIN_MS = 10_000;

// A server of Codex that lives as long as `work`. Only the server that has a thread loaded may write to it, so a thread that
// is made here is free for any other one afterwards.
export async function withOwnServer<T>(work: (rpc: ProbeRpc) => Promise<Result<T>>): Promise<Result<T>> {
  // A socket's path may only have about 100 characters, and the usual folder for temporary files is long.
  const folder = mkdtempSync("/tmp/spec-codex-"), socket = join(folder, "s");
  let server: Bun.Subprocess | undefined;
  try {
    server = Bun.spawn(["codex", "app-server", "--listen", `unix://${socket}`], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    const connection = await connected(socket, server);
    if (!connection.ok) return connection;
    try { return await work(connection.value); } finally { connection.value.close(); }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    server?.kill();
    await server?.exited;
    rmSync(folder, { recursive: true, force: true });
  }
}

async function connected(socket: string, server: Bun.Subprocess): Promise<Result<ProbeRpc>> {
  const deadline = Date.now() + STARTS_WITHIN_MS;
  let reason = "it didn't start";
  while (Date.now() < deadline && server.exitCode === null) {
    const connection = existsSync(socket) ? await connectSocket(socket) : undefined;
    if (connection?.ok) return connection;
    reason = connection?.reason ?? reason;
    await Bun.sleep(50);
  }
  return { ok: false, reason: `Codex's server: ${reason}` };
}
