import type { WriterSelectionSession } from "../runtime/codex/writer-selection";

const digest = (data: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(data), "hex");
const idle = new WeakMap<WriterSelectionSession, { receiver: WriterSelectionSession; pin: string }>();

export function verifiedIdleLauncher(row: WriterSelectionSession, cwd: string, revision: string, sessions: readonly WriterSelectionSession[]) {
  const verified = idle.get(row);
  idle.delete(row);
  return !!verified && sessions.includes(verified.receiver) && verified.pin === digest([row, cwd, revision, verified.receiver]);
}

