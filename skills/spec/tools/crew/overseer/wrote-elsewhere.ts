import type { Result } from "../../core/result";
import type { Hub } from "../../hub/open";
import { dropUnsaid, keepUnsaid, unsaidIn } from "../run-notes";
import { crewName, crewsOfChat, type ChatCrew } from "./crews-of-chat";

// A person wrote in a chat that ran a crew once. The message stays in that chat, where every overseer finds it. This one line
// only wakes whoever directs the crew. It belongs to the crew, so it outlasts a move.

type About = Pick<ChatCrew, "run" | "spec">;

// The hook that notices comes before the app has written the message down.
export const wroteElsewhere = ({ spec }: Pick<ChatCrew, "spec">): string =>
  `A person wrote in an earlier chat of the ${crewName(spec === undefined ? {} : { spec })}. It counts as if they had written it here. Next: crew overseer${spec === undefined ? "" : ` --spec ${spec}`}, then crew note. When it isn't listed yet, look again after your next step`;

export const keepWrote = (hub: Hub, crew: About): Result<void> => keepUnsaid(hub, crew.run, wroteElsewhere(crew));

// Whoever reads the chats now finds the message itself.
export const dropWrote = (hub: Hub, crew: About): Result<void> => dropUnsaid(hub, crew.run, [wroteElsewhere(crew)]);

// For any crew that this session directs, because it has one wait for all of them.
export function wroteFor(hub: Hub, overseer: string): string | undefined {
  const crews = crewsOfChat(hub, overseer);
  if (!crews.ok) return undefined;
  return crews.value.directs.map(({ run, spec }) => {
    const kept = unsaidIn(hub, run), line = wroteElsewhere(spec === undefined ? {} : { spec });
    return kept.ok && kept.value.includes(line) ? line : undefined;
  }).find((line) => line !== undefined);
}
