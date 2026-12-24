import { existsSync } from "node:fs";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { hubFile, hubFolder } from "../hub/files";
import { openHub } from "../hub/open";
import { newsOf } from "../sessions/news";
import { lookSoon, wasAway } from "../sync/look-soon";
import { contextOutput } from "./context-output";

// Tells a session what happened to its spec, with its next prompt and when it is reopened. Between its steps after-step.ts
// does the same.

// A host throws away what a hook printed when it ran out of time.
const BUSY_MS = 500;
const REOPENED_WAITS_MS = 3_000;

export interface Telling {
  text?: string;
  // Call it after the text was printed.
  told(): void;
}

// Undefined: this session follows no spec, or nobody here ever used one. Then nothing is created either.
export async function newsAtHook(session: string, { isReopened = false, isPrompt = false } = {}): Promise<Telling | undefined> {
  const folder = hubFolder();
  if (!existsSync(hubFile(folder, 1))) return undefined;
  const opened = openHub(folder);
  if (!opened.ok) return undefined;
  const hub = opened.value;
  hub.db.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
  let news = await newsOf(hub, session);
  if (!news.ok || !news.value) {
    hub.close();
    return undefined;
  }
  // Somebody who opens a lid just types on, and no hook says so.
  const isBack = isReopened || (isPrompt && wasAway(hub, news.value.listener.project, Date.now()));
  const looked = lookSoon(hub, news.value.listener.project, Date.now(), isReopened);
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

if (import.meta.main) {
  try {
    const payload = parseJson(await Bun.stdin.text());
    // A helper agent runs the same hooks under its session's id. The news is for the session itself.
    if (isRecord(payload) && payload.agent_id === undefined && typeof payload.session_id === "string" && typeof payload.hook_event_name === "string") {
      const telling = await newsAtHook(payload.session_id, { isReopened: payload.hook_event_name === "SessionStart", isPrompt: payload.hook_event_name === "UserPromptSubmit" });
      await printAndMark(contextOutput(payload.hook_event_name, [telling?.text]), telling);
    }
  } catch {
    // Fail open: news comes again at the next prompt.
  }
  process.exit(0);
}
