import type { WorkerHost } from "../../runtime/worker-host";
import { isSession, type Crews, type CrewRun } from "../rules/crews";
import { roleIn, roleOf, type Role, type Rotation } from "../rules/rotation";
import { settleStart } from "./start-session";

// Whether a chat was started to run a crew next. Its row knows that, or its host when the answer to the start got lost.

export type StartedChat = Role | { kind: "unsettled"; reason: string };

export interface StartedChatPorts {
  session: string;
  host: Pick<WorkerHost, "find">;
  // Whether this chat can be what came of a start that got no answer. Its host is asked only then.
  maybe(rotation: Rotation): boolean;
  isGone(sender: string): boolean;
  now(): number;
}

export async function startedChat({ runs, rotations }: Pick<Crews, "runs" | "rotations">, { commonDir }: Pick<CrewRun, "commonDir">, { session, host, maybe, isGone, now }: StartedChatPorts): Promise<StartedChat | undefined> {
  const known = { runs, rotations: rotations.filter(({ run }) => runs.some((each) => each.id === run && each.commonDir === commonDir)) };
  const role = roleOf(known, session);
  if (role) return role;
  for (const rotation of known.rotations) {
    const { start, sender } = rotation;
    if (rotation.session !== undefined || !start || !maybe(rotation)) continue;
    const fate = await settleStart(host, start, isGone(sender), now);
    if (fate.kind === "unknown" || fate.kind === "outstanding") return { kind: "unsettled", reason: fate.reason };
    if (fate.kind === "confirmed" && isSession({ session: fate.start.id }, session)) return roleIn(known, rotation, session);
  }
  return undefined;
}
