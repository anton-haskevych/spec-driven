import { occupies, type Worker } from "./crews";

// Why nobody writes to this worker in Claude's cloud now. One message is on its way at a time, and a higher number would hide
// that an answer got lost. `confirmed` is the newest message it confirmed.
export function whyNotToCloud({ title, cloud, message, ...worker }: Worker, name: string, confirmed?: number): string | undefined {
  const answer = cloud?.question?.answerNumber;
  if (!occupies(worker)) return `${title} is closed for good. Launch its phase again instead`;
  if (cloud?.leaves) return `${title} has a stop request, so nobody writes to it any more`;
  if (message) return `not sent. ${name} has not confirmed message ${message.number ?? ""} yet. Say it again once a tick shows that it did`;
  return answer !== undefined && confirmed !== undefined && answer > confirmed ? `not sent. The answer to its question got lost and goes out again with the next tick. Say it after that` : undefined;
}
