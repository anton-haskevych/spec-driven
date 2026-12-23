import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { read, type Hub } from "../hub/open";
import type { Lease } from "../hub/lease";
import { takeSendingWhenLeft } from "../record/sending-turn";
import { isLeftToSend } from "../record/unsent";

const ENTRY = join(import.meta.dir, "sender-main.ts");

export interface SenderStart { project: string; mainDir: string; turn: Lease }

// It goes on when the session that starts it closes. If it never comes up, its turn runs out and the next command starts
// another one. A test plays the sender itself, because it must not leave processes behind.
function startSender(start: SenderStart): void {
  if (process.env.NODE_ENV === "test") return;
  Bun.spawn([process.execPath, ENTRY, JSON.stringify(start)], { cwd: import.meta.dir, env: backgroundEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
}

// For whoever looks at a project: its last sender can have died, or given up while the remote was away.
export function sendWhatIsLeft(hub: Hub, project: string, mainDir: string, now: number): void {
  const left = read(hub, (db) => isLeftToSend(db, project));
  const turn = left.ok && left.value ? takeSendingWhenLeft(hub, project, now) : undefined;
  if (turn) startSender({ project, mainDir, turn });
}
