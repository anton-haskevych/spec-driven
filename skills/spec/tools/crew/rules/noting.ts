import type { Result } from "../../core/result";
import { queuedTime, type PersonMessage } from "../../runtime/overseer-chat";

// Which messages an overseer still has to deal with, and what a note may leave out: nothing it was shown.

export interface ReadChat {
  session: string;
  notedThrough?: string;
  // Everything a person wrote there.
  messages: readonly PersonMessage[];
}

// How far a chat was dealt with. It moves only from where the caller read it.
export interface Mark { session: string; was?: string; through: string }

// A mark that isn't there any more hides nothing. One of a message that waited in a
// queue names its time.
export function unnoted({ messages, notedThrough }: ReadChat): readonly PersonMessage[] {
  if (notedThrough === undefined) return messages;
  const at = messages.findIndex(({ id }) => id === notedThrough);
  if (at >= 0) return messages.slice(at + 1);
  const queuedAt = queuedTime(notedThrough);
  return queuedAt === undefined ? messages : messages.filter((message) => message.at === undefined || message.at > queuedAt);
}

export interface Shown {
  chats: { session: string; messages: PersonMessage[] }[];
  // How many follow once these are noted.
  more: number;
}

// The app cuts a long answer, and what is cut would be lost. Each message is shown whole.
const SHOWN_CHARS = 16_000;

export function toShow(chats: readonly ReadChat[]): Shown {
  const all = chats.flatMap((chat) => unnoted(chat).map((message) => ({ session: chat.session, message })));
  let chars = 0;
  const fits = all.findIndex(({ message: { text, before = "" } }, index) => (chars += text.length + before.length) > SHOWN_CHARS && index > 0);
  const shown = fits < 0 ? all : all.slice(0, fits);
  return {
    chats: chats.flatMap(({ session }) => { const messages = shown.flatMap((each) => each.session === session ? [each.message] : []); return messages.length ? [{ session, messages }] : []; }),
    more: all.length - shown.length,
  };
}

// The marks after a note that deals with these messages, or those it skipped.
export function marksAfter(chats: readonly ReadChat[], dealtWith: ReadonlySet<string>): { skipped: Shown } | { marks: Mark[] } {
  const { chats: shown, more } = toShow(chats);
  const skipped = shown.flatMap(({ session, messages }) => { const left = messages.filter(({ id }) => !dealtWith.has(id)); return left.length ? [{ session, messages: left }] : []; });
  if (skipped.length) return { skipped: { chats: skipped, more } };
  return { marks: chats.flatMap((chat) => {
    const { session, notedThrough } = chat, open = unnoted(chat);
    const next = open.findIndex(({ id }) => !dealtWith.has(id));
    const through = open.at(next < 0 ? -1 : next - 1);
    return through && next !== 0 ? [{ session, through: through.id, ...(notedThrough !== undefined && { was: notedThrough }) }] : [];
  }) };
}

const LONG_CHARS = 1_000;
const inOneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// What the person said, from the messages it is in. Nobody writes it down from memory.
export function wordsFrom(sources: readonly PersonMessage[], given: string | undefined): Result<string> {
  const said = sources.map(({ text }) => text).join("\n");
  if (given !== undefined) return sources.some(({ text }) => inOneLine(text).includes(inOneLine(given))) ? { ok: true, value: given }
    : { ok: false, reason: `these words are not in the messages it names: "${given}". Copy them exactly, or leave words out to keep the whole message` };
  return said.length <= LONG_CHARS ? { ok: true, value: said } : { ok: false, reason: "the message is long. Give the part that counts as words, copied exactly" };
}
