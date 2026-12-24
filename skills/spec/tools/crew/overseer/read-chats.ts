import type { ChatOf } from "../../runtime/overseer-chat";
import type { Hub } from "../../hub/open";
import { toShow, unnoted, type ReadChat } from "../rules/noting";
import { chatsOf, type CrewChat } from "./instruction-store";

// What a person wrote in every chat that ran a crew. A message stays in its chat and is read there.

export interface CrewChats {
  read: ReadChat[];
  unread: { session: string; notedThrough?: string; reason: string }[];
}

export async function readChats(hub: Hub, run: string, chatOf: ChatOf): Promise<CrewChats> {
  const chats = chatsOf(hub, run);
  if (!chats.ok) throw Error(chats.reason);
  const looks = await Promise.all(chats.value.map(async (chat) => ({ chat, messages: await chatOf(chat.session, chat.home).messages(chat.session) })));
  const result: CrewChats = { read: [], unread: [] };
  for (const { chat, messages } of looks) {
    const { session, notedThrough } = chat, known = { session, ...(notedThrough !== undefined && { notedThrough }) };
    if (messages.ok) result.read.push({ ...known, messages: messages.value.filter(isForThisCrew(chat)) });
    else result.unread.push({ ...known, reason: messages.reason });
  }
  return result;
}

const isForThisCrew = ({ since }: CrewChat) => ({ at }: { at?: number }) => since === undefined || at === undefined || at > since;

// One line for whoever goes on with the crew. A chat that can't be read is named by the briefing.
export function unnotedLine({ read }: CrewChats, spec: string | undefined): string | undefined {
  const count = read.reduce((sum, chat) => sum + unnoted(chat).length, 0);
  if (!count) return undefined;
  const elsewhere = toShow(read).chats.length > 1 ? ", some in an earlier chat" : "";
  return `${count === 1 ? "1 message from a person is" : `${count} messages from a person are`} not noted${elsewhere}. Next: crew overseer${spec === undefined ? "" : ` --spec ${spec}`}, then crew note`;
}
