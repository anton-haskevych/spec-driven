import { isoTimestamp } from "../../core/schedule";
import type { PersonMessage } from "../../runtime/overseer-chat";
import { aboutText, currentInstructions, type Current, type Instruction, type Reader } from "../rules/instructions";
import { toShow, type Shown } from "../rules/noting";
import type { CrewChats } from "./read-chats";

// What a crew is held to and what nobody dealt with yet, as text for whoever runs it next.

const indented = (text: string) => text.split("\n").map((line) => `   ${line}`);

export function instructionLines(rows: readonly Instruction[], reader: Reader): string[] {
  const current = currentInstructions(rows, reader), byId = new Map(rows.map((row) => [row.id, row]));
  const part = (kind: Instruction["kind"], title: string) => {
    const those = current.filter(({ row }) => row.kind === kind);
    return those.length ? [`${title} (${those.length}):`, ...those.flatMap((each) => instructionText(each, byId, reader === "overseer"))] : [];
  };
  return [...part("instruction", "Instructions, in the person's words"), ...part("promise", "Promised to the person")];
}

function instructionText({ row, except }: Current, byId: ReadonlyMap<string, Instruction>, isOverseer: boolean): string[] {
  const { id, kind, words, meaning, why, forWorkers, replaces } = row;
  return [
    `${id} · for ${aboutText(row)}${isOverseer && kind === "instruction" && !forWorkers ? " · workers don't read it" : ""}`,
    ...indented(`"${words}"`),
    ...meaning === words ? [] : indented(`Means: ${meaning}`),
    ...why ? indented(`Why: ${why}`) : [],
    ...except.flatMap((other) => indented(`Except for ${aboutText(other)}, see ${other.id}`)),
    ...replaces.flatMap((old) => indented(`Replaces ${old}: "${byId.get(old)?.words ?? "gone"}"`)),
  ];
}

export function unnotedLines({ read, unread }: CrewChats): string[] {
  const shown = toShow(read), count = shown.chats.reduce((sum, { messages }) => sum + messages.length, 0);
  return [
    ...count ? [`Not noted yet (${count + shown.more}). Some may be done already, so check before you act. Then save them with crew note:`, ...messageLines(shown)] : [],
    ...unread.map(({ session, notedThrough, reason }) => `The chat of session ${session} can't be read (${reason}). ${notedThrough ? `Noted there through ${notedThrough}` : "Nothing in it was noted"}`),
  ];
}

export function messageLines({ chats, more }: Shown): string[] {
  return [...chats.flatMap(({ session, messages }) => [`In the chat of session ${session}:`, ...messages.flatMap(messageText)]),
    ...more ? [`${more} more. They are shown once these are noted.`] : []];
}

function messageText({ id, text, sender, at, before }: PersonMessage): string[] {
  return [[id, at !== undefined && isoTimestamp(new Date(at)), sender === "unclear" && "sender unclear, so it approves nothing"].filter(Boolean).join(" · "),
    ...before ? indented(`(after: "${before.replace(/\s+/g, " ")}")`) : [], ...indented(text)];
}
