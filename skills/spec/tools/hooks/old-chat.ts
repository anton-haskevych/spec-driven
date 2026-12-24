import { overseerChat } from "../commands/crew/worker-hosts";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { crewName, type ChatCrew } from "../crew/overseer/crews-of-chat";
import { keepWrote, wroteElsewhere } from "../crew/overseer/wrote-elsewhere";
import { hears, oldChatOrder } from "../crew/rules/old-chat";
import { waitRuns } from "../crew/wait-file";
import { whoDirects } from "../crew/who-directs";
import type { Hub } from "../hub/open";
import { howToOpen, type ChatOf } from "../runtime/overseer-chat";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import { hubForHook } from "./hook-hub";

// A person typed in a chat that ran these crews once. Loaded only then, because it reads the list of sessions.

export interface OldChatDeps {
  // Of the Claude folder that the overseer works in.
  sessions(home: string): Result<LiveSession[]>;
  chatOf: ChatOf;
  keep?: typeof keepWrote;
}

const system: OldChatDeps = { sessions: (home) => loadLiveSessions(home, psProcStarts(systemRunner)), chatOf: overseerChat };

export function answerInOldChat(hub: Hub, left: readonly ChatCrew[], { sessions, chatOf, keep = keepWrote }: OldChatDeps): string {
  return left.map((crew) => {
    const { overseer, home, commonDir, title } = crew, isKept = keep(hub, crew).ok;
    const listed = sessions(home ?? defaultClaudeHome());
    const verdict = whoDirects(overseer, listed.ok ? listed.value : [], undefined);
    const how = hears({ verdict, isWaiting: isKept && waitRuns(commonDir, overseer) });
    const name = (verdict.kind === "other" ? verdict.name : undefined) ?? title;
    return oldChatOrder(how, { crew: crewName(crew), runsIn: name === undefined ? `session ${overseer.split("-")[0]}` : `"${name}"`, open: howToOpen(chatOf(overseer, home), overseer), line: wroteElsewhere(crew) });
  }).join("\n\n");
}

export function personTyped(left: readonly ChatCrew[]): string | undefined {
  const hub = hubForHook();
  if (!hub) return undefined;
  try { return answerInOldChat(hub, left, system); } finally { hub.close(); }
}
