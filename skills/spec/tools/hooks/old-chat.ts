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
import { appOf, codexThread } from "../runtime/identity";
import { howToOpen, type ChatOf } from "../runtime/overseer-chat";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import { hubForHook } from "./hook-hub";

// A person typed in a chat that ran these crews once. Loaded only then, because it reads the list of sessions.

export interface OldChatDeps {
  // The sessions among which that overseer would be, by the Claude folder it works in.
  sessions(overseer: string, home: string): Promise<Result<LiveSession[]>>;
  chatOf: ChatOf;
  // How this chat writes to another one of its own app. Claude's finds a session by its name, Codex's a thread by its id.
  tool: "SendMessage" | "send_message_to_thread";
  keep?: typeof keepWrote;
}

// The app throws a hook away after 10 seconds, and then the old chat would act on the message itself.
const LOOKS_FOR_MS = 3_000;

const within = <T>(work: Promise<T>, late: T): Promise<T> => Promise.race([work, Bun.sleep(LOOKS_FOR_MS).then(() => late)]);

const system: Omit<OldChatDeps, "tool"> = {
  async sessions(overseer, home) {
    switch (appOf(overseer)) {
      case "claude": return loadLiveSessions(home, psProcStarts(systemRunner));
      case "codex": return codexAtWork(overseer);
    }
  },
  chatOf: overseerChat,
};

export async function answerInOldChat(hub: Hub, left: readonly ChatCrew[], { sessions, chatOf, tool, keep = keepWrote }: OldChatDeps): Promise<string> {
  // First of all, so that nothing below can lose it.
  const kept = left.map((crew) => ({ crew, isKept: keep(hub, crew).ok }));
  const orders = kept.map(async ({ crew, isKept }) => {
    const { overseer, home, commonDir, title } = crew;
    const listed = await within(sessions(overseer, home ?? defaultClaudeHome()), { ok: false, reason: "no answer" });
    const verdict = whoDirects(overseer, listed.ok ? listed.value : [], undefined), name = verdict.kind === "other" ? verdict.name : undefined;
    const thread = tool === "send_message_to_thread" ? codexThread(overseer) : undefined;
    // Without a name Claude's tool finds nobody. Codex's says itself when a thread can't be reached.
    const heard = hears({ verdict: tool === "SendMessage" || verdict.kind !== "other" ? verdict : { ...verdict, name: undefined }, isWaiting: isKept && waitRuns(commonDir, overseer) });
    const how = thread !== undefined && heard.by !== "its wait" ? { by: "message", to: thread } as const : heard;
    const runsIn = name ?? title, open = await within(howToOpen(chatOf(overseer, home), overseer), "its app");
    return oldChatOrder(how, { crew: crewName(crew), runsIn: runsIn === undefined ? `session ${overseer.split("-")[0]}` : `"${runsIn}"`, open, line: wroteElsewhere(crew), tool });
  });
  return (await Promise.all(orders)).join("\n\n");
}

export async function personTyped(left: readonly ChatCrew[], { tool }: Pick<OldChatDeps, "tool">): Promise<string | undefined> {
  const hub = hubForHook();
  if (!hub) return undefined;
  try { return await answerInOldChat(hub, left, { ...system, tool }); } finally { hub.close(); }
}
