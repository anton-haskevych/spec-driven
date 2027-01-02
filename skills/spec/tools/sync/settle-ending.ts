import { SOON, type Stop } from "./stuck-specs-rules";

// Raise it when a rule of proof or release changes, or boards where nothing moves hear of it a day later. Two versions beside each
// other judge once each, and not in turns.
export const SETTLE_RULES = 1;

// How a settle ended. Whoever starts the next one reads this and no text.
export interface SettleEnding {
  // "not here": this project or these tools release nothing. "waits": for a person, a release or a commit. "time was up": there was
  // more to ask than fits, which is normal.
  end: "finished" | "not here" | "waits" | "time was up" | "failed";
  why?: string;
  // Specs that could not be judged or written. The others were.
  stuck?: ReadonlyMap<string, Stop>;
  // Specs with a question that had to wait. Absent: it didn't get as far as judging.
  withheld?: ReadonlySet<string>;
  // When to look again though the hub hears of nothing new, in milliseconds after this settle began. 0: at once. Specs that are
  // stuck have times of their own.
  again: number;
  // Specs that somebody worked on while this settle wrote, so nothing was released or finished for them.
  passedOver?: ReadonlySet<string>;
  // What this clone could not say about merges, by questionKey. Absent: not all was asked, or Git failed.
  unanswerable?: ReadonlySet<string>;
}

export const failed = (why: string, again = SOON): SettleEnding => ({ end: "failed", why, again: Math.min(again, SOON) });
