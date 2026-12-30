import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { isPersonsMessage } from "../runtime/claude/prompt-sender";
import { newsOf } from "../sessions/news";
import { fileTail, lastContextTokens } from "../sessions/usage";
import { lookSoon, OLD_FOR_A_READER_MS, wasAway } from "../sync/look-soon";
import type { Hub } from "../hub/open";
import { gitAt } from "../core/git";
import { systemRunner } from "../core/run";
import { projectHere } from "../workspaces/clone-hub";
import { afterSummary, CONTEXT_TAG, moveLine, sessionBudgetMemory } from "./context-budget";
import { contextOutput } from "./context-output";
import { hubForHook } from "./hook-hub";
import { CLAUDE_WORDS, crewsHere, leftOrder } from "./overseer-lines";

// Tells a session what happened to its spec, with its next prompt and when it is reopened, and a chat that runs or ran a crew
// what that means for it. Between its steps after-step.ts does the same.

const REOPENED_WAITS_MS = 3_000;

export interface Telling {
  text?: string;
  // Call it after the text was printed.
  told(): void;
}

interface AtHook { isReopened?: boolean; isPrompt?: boolean; isNew?: boolean; cwd?: string }

// Git asks no remote here. One that doesn't answer must not hold up a prompt.
const LOCAL_MS = 1_000;

// A session that follows no spec keeps its project current as well, and the look starts whoever still has to send something.
// After a restart nothing else would. It hears nothing of it and doesn't wait.
function wakeProject(hub: Hub, cwd: string): void {
  const here = projectHere(gitAt(cwd, { run: (argv, options) => systemRunner.run(argv, { timeoutMs: LOCAL_MS, ...options }) }));
  if (here) void lookSoon(hub, here, Date.now());
}

// Undefined: this session follows no spec, or nobody here ever used one. Then nothing is created either.
export async function newsAtHook(session: string, { isReopened = false, isPrompt = false, isNew = false, cwd }: AtHook = {}): Promise<Telling | undefined> {
  const hub = hubForHook();
  if (!hub) return undefined;
  let news = await newsOf(hub, session);
  if (!news.ok || !news.value) {
    if (news.ok && cwd !== undefined && (isReopened || isPrompt || isNew)) wakeProject(hub, cwd);
    hub.close();
    return undefined;
  }
  // Somebody who opens a lid just types on, and no hook says so.
  const isBack = isReopened || (isPrompt && wasAway(hub, news.value.listener.project, Date.now()));
  const looked = lookSoon(hub, news.value.listener, Date.now(), isReopened ? { olderThan: OLD_FOR_A_READER_MS } : {});
  if (isBack && looked) {
    await Promise.race([looked, Bun.sleep(REOPENED_WAITS_MS)]);
    const newer = await newsOf(hub, session);
    if (newer.ok && newer.value) news = newer;
  }
  const { text, heard } = news.value!;
  return { ...(text !== undefined && { text }), told() { heard(); hub.close(); } };
}

const toHost = (output: string): Promise<unknown> => Bun.write(Bun.stdout, `${output}\n`);

export async function printAndMark(output: string | undefined, telling: Pick<Telling, "told"> | undefined, print = toHost): Promise<void> {
  if (output !== undefined) await print(output);
  telling?.told();
}

interface HookPayload extends Record<string, unknown> { session_id: string; hook_event_name: string }

// A session that just started has nothing to catch up with, so it doesn't wait for the look.
export function momentOf({ hook_event_name: event, source }: Record<string, unknown>): AtHook {
  if (event === "UserPromptSubmit") return { isPrompt: true };
  return event !== "SessionStart" ? {} : source === "startup" ? { isNew: true } : { isReopened: true };
}

const isCompact = ({ hook_event_name: event, source }: HookPayload) => event === "SessionStart" && source === "compact";

// Claude drops the hooks of a skill when it reopens a chat, so an overseer hears here as well that it is time to move.
async function crewLine(payload: HookPayload): Promise<string | undefined> {
  const { session_id: session, hook_event_name: event } = payload;
  if (event !== "UserPromptSubmit" && !isCompact(payload)) return undefined;
  const crews = crewsHere(session);
  if (isCompact(payload)) return crews?.directs.length ? afterSummary(crews.directs, sessionBudgetMemory(session)) : crews?.left.length ? `${CONTEXT_TAG} ${leftOrder(crews.left)}` : undefined;
  if (!crews?.directs.length) return crews?.left.length && isPersonsMessage(payload.prompt) ? (await import("./old-chat")).personTyped(crews.left, { tool: "SendMessage" }) : undefined;
  return moveLine(payload, crews.directs, (id) => sessionBudgetMemory(id), (transcript) => ({ tokens: lastContextTokens(fileTail(transcript)) }), CLAUDE_WORDS);
}

if (import.meta.main) {
  try {
    const payload = parseJson(await Bun.stdin.text());
    // A helper agent runs the same hooks under its session's id. The news is for the session itself.
    if (isRecord(payload) && payload.agent_id === undefined && typeof payload.session_id === "string" && typeof payload.hook_event_name === "string") {
      const { session_id: session, hook_event_name: event } = payload, given: HookPayload = { ...payload, session_id: session, hook_event_name: event };
      // Neither may keep the other one back.
      const crew = await crewLine(given).catch(() => undefined);
      const telling = isCompact(given) ? undefined : await newsAtHook(session, { ...momentOf(given), cwd: typeof given.cwd === "string" ? given.cwd : undefined }).catch(() => undefined);
      await printAndMark(contextOutput(event, [crew, telling?.text]), telling);
    }
  } catch {
    // Fail open: news comes again at the next prompt.
  }
  process.exit(0);
}
