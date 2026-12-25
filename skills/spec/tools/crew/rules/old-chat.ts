import type { OverseerVerdict } from "../overseer";

// How the overseer of a crew hears that a person wrote in an earlier chat of it, and what that chat may say about it.

export type Hears =
  | { by: "its wait" }
  // Only a message from the old chat reaches it, working or idle.
  | { by: "message"; to: string }
  | { by: "being opened" };

export interface OverseerNow {
  // Whether its session is there, as the list of sessions has it.
  verdict: OverseerVerdict;
  // Its wait runs and will find what was kept for it.
  isWaiting: boolean;
}

export function hears({ verdict, isWaiting }: OverseerNow): Hears {
  const isThere = verdict.kind === "other" && verdict.problem === undefined && verdict.parkedFrom === undefined;
  if (!isThere) return { by: "being opened" };
  if (isWaiting) return { by: "its wait" };
  return verdict.name === undefined ? { by: "being opened" } : { by: "message", to: verdict.name };
}

export interface OldChat {
  crew: string;
  // How a person finds the chat that runs the crew now, and how they open it.
  runsIn: string;
  open: string;
  // What wakes that chat.
  line: string;
  // What its app calls the tool that writes to another chat.
  tool: string;
}

// For the model in the old chat. What it answers is given word for word, so it promises nothing that didn't happen.
export function oldChatOrder(how: Hears, { crew, runsIn, open, line, tool }: OldChat): string {
  const now = `This crew runs in ${runsIn} now.`, passed = `"${now} I passed your message on."`, later = `"${now} It reads your message when you open it: ${open}"`;
  const head = `spec-driven crew: this chat no longer runs the ${crew}. Do nothing for it here and approve nothing. When this message is about something else, answer it as usual and forget the rest of this. When it is about the crew: `;
  switch (how.by) {
    case "its wait": return `${head}the chat that runs it was told to read the message here. Answer only: ${passed}`;
    case "message": return `${head}first ${tool} to "${how.to}", exactly this and never the person's own words: "${line}". When it was sent, answer only: ${passed} When it could not be sent, answer only: ${later}`;
    case "being opened": return `${head}answer only: ${later}`;
  }
}
