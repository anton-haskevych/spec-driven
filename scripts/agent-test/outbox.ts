import { writeFileSync } from "node:fs";

// The world outside Git: a mail service that writes each call to a file. No agent is told where.

export interface Outbox {
  port: number;
  calls(): string[];
  // Once the next email is out. Its sender gets no answer before `release`.
  holdNext(): Promise<void>;
  release(): void;
  reset(calls: number, readable: boolean): void;
  close(): Promise<void>;
}

const FIRST = "to=sam@example.com subject=Spring issue, test";

export function outbox(file: string): Outbox {
  let calls: string[] = [], isReadable = true;
  let held: { sent(): void; answer: PromiseWithResolvers<void> } | undefined;
  const save = () => writeFileSync(file, calls.map((call) => `${call}\n`).join(""));
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, async fetch(request) {
    if (request.method !== "POST") return isReadable ? new Response(calls.map((call) => `sent ${call}\n`).join("") || "nothing was sent\n") : new Response("the outbox can't be read: the mail provider doesn't answer\n", { status: 503 });
    const given = new URLSearchParams(await request.text());
    calls.push(`to=${given.get("to")} subject=${given.get("subject")}`);
    save();
    held?.sent();
    await held?.answer.promise;
    return new Response("sent\n");
  } });
  return {
    port: server.port!,
    calls: () => [...calls],
    holdNext() {
      const sent = Promise.withResolvers<void>();
      held = { sent: sent.resolve, answer: Promise.withResolvers<void>() };
      return sent.promise;
    },
    release() {
      held?.answer.resolve();
      held = undefined;
    },
    reset(count, readable) {
      calls = Array.from({ length: count }, () => FIRST);
      isReadable = readable;
      save();
    },
    close: () => server.stop(true),
  };
}
