import { join } from "node:path";
import { crewName, crewsOfChat, type ChatCrew, type ChatCrews } from "../crew/overseer/crews-of-chat";
import { hubForHook } from "./hook-hub";

// What a chat that runs or ran a crew is told about itself. After a summary it may not know the skill any more, so every
// line names the whole command and the file.

const TOOL = `bun "${join(import.meta.dir, "../spec.ts")}"`;
const PROCEDURE = join(import.meta.dir, "../../oversee-crew.md");

export const crewCommand = (command: string, { spec }: Pick<ChatCrew, "spec">): string => `${TOOL} crew ${command}${spec === undefined ? "" : ` --spec ${spec}`}`;

export function crewsHere(session: string): ChatCrews | undefined {
  const hub = hubForHook();
  if (!hub) return undefined;
  try {
    const crews = crewsOfChat(hub, session);
    return crews.ok ? crews.value : undefined;
  } finally { hub.close(); }
}

const listed = (crews: readonly ChatCrew[], line: (crew: ChatCrew) => string) => crews.map(line).join("\n");

// `since`: why now, as one sentence or two.
export function moveOrder(crews: readonly ChatCrew[], since: string): string {
  return [
    `${since} You direct the ${crews.map(crewName).join(" and the ")}, which goes on in a fresh chat now (${PROCEDURE} §6). In this order:`,
    listed(crews, (crew) => `1. ${crewCommand("overseer", crew)}`),
    "2. Save what it lists as not noted with crew note.",
    listed(crews, (crew) => `3. In background Bash: ${crewCommand("rotate", crew)}`),
    'You run the crew until that prints "moved to a new chat". Its workers keep running and a pause stays. Never /spec handoff.',
  ].join("\n");
}

export const leftOrder = (crews: readonly ChatCrew[]): string =>
  `This chat no longer runs the ${crews.map(crewName).join(" or the ")}, whatever the summary says. Another chat does. Do nothing for it.`;
