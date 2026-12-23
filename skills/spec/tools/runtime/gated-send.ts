import type { SendGate } from "./worker-host";

export type GatedSend<Reply> = { reply: Promise<Reply> } | { refused: string };

// Once the send was issued it counts as sent, whatever the gate says or throws afterwards.
export async function sendThrough<About, Reply>(gate: SendGate<About>, about: About, send: () => Promise<Reply>): Promise<GatedSend<Reply>> {
  const issued: Promise<Reply>[] = [];
  const issue = () => {
    if (issued.length) return;
    const reply = send();
    // It is awaited only after the gate let go of its lock.
    reply.catch(() => {});
    issued.push(reply);
  };
  const refused = await gate(about, issue).catch(error => error instanceof Error ? error.message : String(error));
  const [reply] = issued;
  return reply ? { reply } : { refused: refused ?? "nothing was sent" };
}
