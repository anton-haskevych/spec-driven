import { settleStart } from "../../crew/actions/start-session";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, type CrewRun } from "../../crew/rules/crews";
import { roleIn, roleOf, TOO_LATE, type Role, type Rotation } from "../../crew/rules/rotation";
import { workerPorts } from "../../crew/worker-ports";
import { appOf, codexThread } from "../../runtime/identity";
import { workerWorld } from "./crew-workers";

// Whether a chat was started to run a crew next. Its row knows that, or its host when the answer to the start got lost.

export type StartedChat = Role | { kind: "unsettled"; reason: string };

export async function startedChat(crews: ProjectCrews, session: string, deps: CrewDeps): Promise<StartedChat | undefined> {
  const { runs, rotations } = crews.store.read();
  const isHere = ({ run }: Rotation) => runs.some(({ id, commonDir }) => id === run && commonDir === crews.commonDir);
  const known = { runs, rotations: rotations.filter(isHere) };
  const role = roleOf(known, session);
  if (role) return role;
  const isOwn = mayBe(session, deps);
  for (const rotation of known.rotations.filter(isOwn)) {
    const fate = await settleStart(deps.hosts[appOf(session)], rotation.start!, workerPorts(workerWorld(crews, deps)).isGone(rotation.sender), () => deps.now().getTime());
    if (fate.kind === "unknown") return { kind: "unsettled", reason: fate.reason };
    if (fate.kind === "arrived" && isSession({ session: fate.start.id }, session)) return roleIn(known, rotation, session);
  }
  return undefined;
}

// Only a start without an answer has to be asked about, and only for a chat that has its name.
function mayBe(session: string, { liveSessions }: CrewDeps): (rotation: Rotation) => boolean {
  let name: { title?: string } | undefined;
  const isCalled = (title: string) => {
    if (!name) {
      const sessions = liveSessions();
      name = sessions.ok ? { title: sessions.value.find(({ sessionId }) => sessionId === session)?.name } : { title };
    }
    return name.title === title;
  };
  return (rotation) => rotation.session === undefined && rotation.start !== undefined
    && (rotation.start.thread ? rotation.start.thread.id === codexThread(session) : isCalled(rotation.title));
}

// Why this chat may do nothing about the crew it names.
export function notForThisChat(chat: StartedChat | undefined, run: CrewRun | undefined): string | undefined {
  switch (chat?.kind) {
    case undefined: return undefined;
    case "late": return `${TOO_LATE}. Whoever wants to take the crew over types /spec oversee-crew in another chat`;
    case "unsettled": return `nobody can tell yet whether this chat was started to run this crew (${chat.reason}). Run this again in a minute, without --replace`;
    case "next": return chat.rotation.run === run?.id ? undefined : `this chat was started to run another crew here, as its title "${chat.rotation.title}" says. Name that one with --spec, or none for the whole board`;
  }
}
