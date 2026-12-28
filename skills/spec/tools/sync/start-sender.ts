import { wakeDocuments } from "./start-documents";
import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { isOffLimits } from "../core/off-limits";
import { systemRunner } from "../core/run";
import { read, type Hub } from "../hub/open";
import { isSomethingLeft, takeSendingWhenLeft, type SenderStart } from "../record/sending-turn";

const ENTRY = join(import.meta.dir, "sender-main.ts");

// It goes on when the session that starts it closes. If it never comes up, its turn runs out and the next command starts
// another one. A test plays the sender itself, because it must not leave processes behind.
export function startSender(start: SenderStart): void {
  if (process.env.NODE_ENV === "test" || isOffLimits(start.commonDir, systemRunner)) return;
  Bun.spawn([process.execPath, ENTRY, JSON.stringify(start)], { cwd: import.meta.dir, env: backgroundEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
}

// For whoever looks at a project: its last sender can have died, or given up while the remote was away. So can a
// command in the middle of a claim.
export function sendWhatIsLeft(hub: Hub, project: string, commonDir: string, now: number, start: (start: SenderStart) => void = startSender): void {
  wakeDocuments(project);
  const left = read(hub, (db) => isSomethingLeft(db, project, now));
  const turn = left.ok && left.value ? takeSendingWhenLeft(hub, project, now) : undefined;
  if (turn) start({ project, commonDir, turn });
}
