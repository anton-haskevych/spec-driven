import { startedChat, type StartedChat } from "../../crew/actions/started-chat";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import type { CrewRun } from "../../crew/rules/crews";
import { TOO_LATE } from "../../crew/rules/rotation";
import { workerPorts } from "../../crew/worker-ports";
import { appOf, codexThread } from "../../runtime/identity";
import { workerWorld } from "./crew-workers";

// What the calling chat was started for, and what it is told when it was not for this crew.

export function chatStartedFor(crews: ProjectCrews, session: string, deps: CrewDeps): Promise<StartedChat | undefined> {
  const sessions = deps.liveSessions();
  const name = sessions.ok ? sessions.value.find(({ sessionId }) => sessionId === session)?.name : undefined;
  return startedChat(crews.store.read(), crews, {
    session, host: deps.hosts[appOf(session)], isGone: workerPorts(workerWorld(crews, deps)).isGone, now: () => deps.now().getTime(),
    maybe: ({ title, start }) => start?.thread ? start.thread.id === codexThread(session) : !sessions.ok || name === title,
  });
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
