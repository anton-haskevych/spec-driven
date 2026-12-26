import { ago } from "../board/cells";
import { counted } from "../core/counted";
import { isRecent } from "./last-sign";

export interface LastWork {
  phase: string;
  tasks?: { done: number; total: number };
  next?: string;
  // The last tick or hand-off note of this phase, by person.
  sign?: { who: string; at: string };
  // Someone else's claim on it. `who` is a session's name when it runs on this machine.
  holder?: { who: string; host?: string; displaced?: boolean };
  // What that person's session last said it held that no remote has.
  left?: { host: string; ahead?: number; edited?: number };
  // Whether the claims of other machines could be read. Without them nobody can say that work stopped.
  claimsRead: boolean;
  me?: string;
  now: Date;
}

// Who worked on a phase last, and how far. The claim decides whether it stopped, never the time alone: a long quiet
// turn looks the same as an empty chair.
export function lastWorkLine(work: LastWork): string | undefined {
  const { phase, tasks, next, sign, holder, claimsRead, me, now } = work;
  const age = sign && ago(new Date(sign.at), now) + " ago";
  const progress = tasks && `${tasks.done} of ${tasks.total} tasks`;
  const rest = [next && `Next: ${next}.`, unpushed(work.left)];
  const isMe = (who: string) => who === me;
  if (holder) {
    const recent = sign !== undefined && isRecent(sign, now);
    const holds = isMe(holder.who) ? "You hold" : `${holder.who} ${recent ? "holds" : "still holds"}`;
    const state = [`${holds} phase ${phase}${holder.host ? ` on ${holder.host}` : ""}${recent ? " and may still be working" : ""}`, age && `last sign ${age}`];
    const advice = !holder.host ? undefined : recent || holder.displaced
      ? 'Ask first, or say "take it over" to take it anyway.' : 'Say "continue" to go on where it stopped.';
    return sentence(state.filter(Boolean).join(", "), progress, [...rest, advice]);
  }
  if (!sign) return undefined;
  const verb = claimsRead ? "stopped" : "last worked";
  return sentence(`${isMe(sign.who) ? "You" : sign.who} ${verb} here ${age}`, [`phase ${phase}`, progress].filter(Boolean).join(", "), rest);
}

function sentence(head: string, detail: string | undefined, rest: readonly (string | undefined)[]): string {
  return [`${head}${detail ? `: ${detail}` : ""}.`, ...rest.filter(Boolean)].join(" ");
}

function unpushed(left: LastWork["left"]): string | undefined {
  if (!left) return undefined;
  const { ahead, edited } = left;
  const parts = [ahead && counted(ahead, "commit"), edited && counted(edited, "edited file")].filter(Boolean);
  return parts.length > 0 ? `Not pushed from ${left.host}: ${parts.join(", ")}.` : undefined;
}
