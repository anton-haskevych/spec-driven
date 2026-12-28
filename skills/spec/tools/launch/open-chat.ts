import { join } from "node:path";
import type { StartIdentity, WorkerHost } from "../runtime/worker-host";
import type { Opened } from "./opened";
import type { LaunchRequest } from "./request";
import { launchTitle } from "./title";

const SKILL = join(import.meta.dir, "../../SKILL.md");

// What the author of a spec tells its reviewer, word for word.
export interface AuthorWords {
  prompt?: readonly string[];
  context?: readonly string[];
}

// A new Codex chat. Nobody sees a terminal that shows whether it opened, so a lost answer is looked up once.
export async function openChat(host: Pick<WorkerHost, "start" | "find">, cwd: string, request: LaunchRequest, words: AuthorWords = {}, record?: (identity: StartIdentity) => boolean): Promise<Opened> {
  const { spec, subCommand, target } = request;
  const title = launchTitle(spec, subCommand, target);
  let sent: StartIdentity | undefined;
  const outcome = await host.start({ cwd, title, skill: SKILL, prompt: firstMessage(request, words) }, async (about, issue) => {
    if (record && !record(about)) return "another sender already issued this start";
    sent = about;
    issue();
    return undefined;
  });
  if (outcome.kind === "not-started") return { line: `launch: ${outcome.reason}`, notStarted: outcome.reason };
  const lookup = outcome.kind === "uncertain" && sent ? await host.find(sent, false) : undefined;
  const chat = `codex://threads/${sent?.thread?.id}`;
  if (outcome.kind === "started" || lookup?.kind === "found") return { confirmed:true, line: `Launched: Codex — ${title} · ${chat}` };
  return { uncertain:true, line: `launch: the start of ${title} isn't confirmed. Look at ${chat} before you start it again.` };
}

// How a Codex chat that a person can open is told what it is for.
export function chatMessage({ subCommand, spec, target, hold }: Pick<LaunchRequest, "subCommand"> & Partial<LaunchRequest>): string {
  return `Use ${SKILL} and the native-entry.md beside it. Request: ${[subCommand, spec, target, hold ? "hold" : undefined].filter(Boolean).join(" ")}`;
}

function firstMessage({ subCommand, spec, target, hold }: LaunchRequest, { prompt, context }: AuthorWords): string {
  return [
    chatMessage({ subCommand, spec, target, hold }),
    ...(subCommand === "review" ? ["Lead this independent review here. Run the persona council first, then delegate to all five specialists. Open no other top-level review chat."] : []),
    ...(prompt ? ["User guidance:", ...prompt] : []),
    ...(context ? ["Author context:", ...context] : []),
  ].join("\n");
}
