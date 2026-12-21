import { isRecord } from "../../core/frontmatter";
import { REMOTE_TIMEOUT_MS } from "../../core/remote-push";

interface Peer { send(value: unknown): void }
interface Sample {
  reader: Peer;
  waiting: Peer[];
  result?: string | null;
}

function reply(peer: Peer, key: string, value?: string | null) {
  try { peer.send({ key, value }); }
  catch { /* A disconnected child falls back to its own bounded read. */ }
}

// One parent channel per sweep. Only the first validated child reads a particular source.
// The parent never runs a blocking command or receives a controller token.
export function monitorBatch() {
  const samples = new Map<string, Sample>();
  return (message: unknown, peer: Peer) => {
    if (!isRecord(message) || typeof message.key !== "string") return;
    const { key, value } = message;
    const sample = samples.get(key);
    if (value === undefined) {
      if (!sample) {
        samples.set(key, { reader: peer, waiting: [] });
        reply(peer, key);
      } else if (sample.result === undefined) sample.waiting.push(peer);
      else reply(peer, key, sample.result);
    } else if (sample?.reader === peer && sample.result === undefined && (typeof value === "string" || value === null)) {
      sample.result = value;
      for (const child of sample.waiting) reply(child, key, value);
      sample.waiting.length = 0;
    }
  };
}

export async function sharedRead(key: string, read: () => string) {
  if (!process.send || !process.connected) return read();
  const request = Promise.withResolvers<string | null | undefined>();
  const receive = (message: unknown) => {
    if (!isRecord(message) || message.key !== key) return;
    const { value } = message;
    if (value === undefined || value === null || typeof value === "string") request.resolve(value);
  };
  process.on("message", receive);
  const timeout = setTimeout(() => request.resolve(undefined), REMOTE_TIMEOUT_MS + 500);
  try {
    process.send({ key });
    const answer = await request.promise;
    if (answer === null) throw Error("Shared observation unavailable");
    if (answer !== undefined) return answer;
    let value: string | null = null;
    try { value = read(); return value; }
    finally { if (process.connected) process.send({ key, value }); }
  } finally {
    clearTimeout(timeout);
    process.off("message", receive);
  }
}
