import { overseerChat } from "../commands/crew/worker-hosts";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { crewName, type ChatCrew } from "../crew/overseer/crews-of-chat";
import { keepWrote, wroteElsewhere } from "../crew/overseer/wrote-elsewhere";
import { hears, oldChatOrder } from "../crew/rules/old-chat";
import { waitRuns } from "../crew/wait-file";
import { whoDirects } from "../crew/who-directs";
import type { Hub } from "../hub/open";
import { codexAtWork } from "../runtime/codex/overseer-chat";
import { appOf } from "../runtime/identity";
import { howToOpen, type ChatOf } from "../runtime/overseer-chat";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import { hubForHook } from "./hook-hub";

// A person typed in a chat that ran these crews once. Loaded only then, because it reads the list of sessions.

export interface OldChatDeps {
  // The sessions among which that overseer would be, by the Claude folder it works in.
  sessions(overseer: string, home: string): Promise<Result<LiveSession[]>>;
  chatOf: ChatOf;
  // Whether this chat can write to another one.
  canMessage: boolean;
  keep?: typeof keepWrote;
}

// The app throws a hook away after 10 seconds, and then the old chat would act on the message itself.
const LOOKS_FOR_MS = 3_000;

const within = <T>(work: Promise<T>, late: T): Promise<T> => Promise.race([work, Bun.sleep(LOOKS_FOR_MS).then(() => late)]);

const system: Omit<OldChatDeps, "canMessage"> = {
  async sessions(overseer, home) {
    switch (appOf(overseer)) {
      case "claude": return loadLiveSessions(home, psProcStarts(systemRunner));
      case "codex": return codexAtWork(overseer);
    }
  },
  chatOf: overseerChat,
};

export async function answerInOldChat(hub: Hub, left: readonly ChatCrew[], { sessions, chatOf, canMessage, keep = keepWrote }: OldChatDeps): Promise<string> {
  // First of all, so that nothing below can lose it.
  const kept = left.map((crew) => ({ crew, isKept: keep(hub, crew).ok }));
  const orders = kept.map(async ({ crew, isKept }) => {
    const { overseer, home, commonDir, title } = crew;
    const listed = await within(sessions(overseer, home ?? defaultClaudeHome()), { ok: false, reason: "no answer" });
    const verdict = whoDirects(overseer, listed.ok ? listed.value : [], undefined), name = verdict.kind === "other" ? verdict.name : undefined;
    // One without a name is reached by nobody.
    const how = hears({ verdict: canMessage || verdict.kind !== "other" ? verdict : { ...verdict, name: undefined }, isWaiting: isKept && waitRuns(commonDir, overseer) });
    const runsIn = name ?? title, open = await within(howToOpen(chatOf(overseer, home), overseer), "its app");
    return oldChatOrder(how, { crew: crewName(crew), runsIn: runsIn === undefined ? `session ${overseer.split("-")[0]}` : `"${runsIn}"`, open, line: wroteElsewhere(crew) });
  });
  return (await Promise.all(orders)).join("\n\n");
}

export async function personTyped(left: readonly ChatCrew[], { canMessage }: Pick<OldChatDeps, "canMessage">): Promise<string | undefined> {
  const hub = hubForHook();
  if (!hub) return undefined;
  try { return await answerInOldChat(hub, left, { ...system, canMessage }); } finally { hub.close(); }
}
