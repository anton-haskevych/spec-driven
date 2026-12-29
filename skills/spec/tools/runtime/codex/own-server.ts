import { homedir } from "node:os";
import { join } from "node:path";
import type { Result } from "../../core/result";
import { initialize, rpcClient, type ProbeRpc } from "./probe-rpc";

const ANSWERS_WITHIN_MS = 15_000;

// A server of Codex that lives as long as `work`, or as this process. Only the server that has a thread loaded may write to
// it, so a thread that is made here is free for any other one afterwards.
export async function withOwnServer<T>(work: (rpc: ProbeRpc) => Promise<Result<T>>): Promise<Result<T>> {
  let server: Bun.Subprocess<"pipe", "pipe", "ignore"> | undefined;
  try {
    const started = server = Bun.spawn(["codex", "app-server"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    const client = rpcClient({
      isOpen: () => started.exitCode === null,
      send(frame) {
        void Promise.all([started.stdin.write(frame + "\n"), started.stdin.flush()])
          .catch(() => client.lost("Codex RPC send failed"));
      },
      close: () => started.kill(),
    }, ANSWERS_WITHIN_MS, () => {});
    void linesTo(started.stdout, client.receive).then(
      () => client.lost("Codex's server ended"),
      () => client.lost("Codex RPC read failed"),
    );
    const connection = await initialize(client, { expectedHome: join(homedir(), ".codex"), experimentalApi: true });
    if (!connection.ok) return connection;
    try { return await work(connection.value); } finally { connection.value.close(); }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    server?.kill();
    await server?.exited;
  }
}

async function linesTo(stream: ReadableStream<Uint8Array>, receive: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) if (line) receive(line);
  }
}
