import type { Result } from "../core/result";
import type { WorkerHost } from "./worker-host";

// The chat of an overseer, as its app keeps it. It is no part of WorkerHost, because a chat with a person is no worker.

export interface PersonMessage {
  // Unique across all chats of this computer.
  id: string;
  text: string;
  // Unclear: the app doesn't say who sent it, and our own tools may have. It approves nothing.
  sender: "person" | "unclear";
  at?: number;
  // How the last answer before it ended. A short reply means nothing without it.
  before?: string;
}

export interface OverseerChat {
  // Everything a person wrote there, oldest first. A chat that can't be read is a problem, never an empty one.
  messages(session: string): Promise<Result<PersonMessage[]>>;
  // What this chat may do without asking now, for StartRequest.permissions. Never guessed: the next chat gets the same.
  permissions(session: string): Promise<Result<string>>;
  // How a person opens it: a command for a terminal, or a link.
  show(session: string): Promise<{ command: string } | { link: string }>;
  // Starts the chat that goes on after this one, for an app where a worker's start would leave it out of a person's reach.
  next?(session: string): Pick<WorkerHost, "start" | "find">;
}

export async function howToOpen(chat: OverseerChat, session: string): Promise<string> {
  const way = await chat.show(session);
  return "command" in way ? way.command : way.link;
}

// Each session has its app, and Claude keeps a chat in the folder it was started from.
export type ChatOf = (session: string, home?: string) => OverseerChat;

const BEFORE_CHARS = 300;

export const endOfAnswer = (text: string): string => text.trim().length > BEFORE_CHARS ? `… ${text.trim().slice(-BEFORE_CHARS)}` : text.trim();

// A message that waits for the overseer to finish its step has no id of its own yet, and gets one when it arrives.
const QUEUED = "queued-";
export const queuedId = (at: number): string => QUEUED + at;
export const queuedTime = (id: string): number | undefined => id.startsWith(QUEUED) ? Number(id.slice(QUEUED.length)) : undefined;
