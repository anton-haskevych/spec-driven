// How a settle ended. Whoever starts the next one reads this and no text.
export interface SettleEnding {
  // "not here": this project or these tools release nothing. "waits": for a person, a release or a commit.
  end: "finished" | "not here" | "waits" | "failed";
  why?: string;
  // Specs that could not be judged or written, and why. The others were.
  unsure?: Readonly<Record<string, string>>;
  // When to look again though the hub hears of nothing new, in milliseconds after the read of the PRs that this settle judged by.
  again: number;
  // Specs that somebody worked on while this settle wrote, so nothing was released or finished for them.
  passedOver?: ReadonlySet<string>;
  // What this clone could not say about merges, by questionKey. Absent: not all was asked, or Git failed.
  unanswerable?: ReadonlySet<string>;
}

export const NEXT_READ = 0;
// GitHub, Git or the board gave no answer, or a release isn't over.
export const SOON = 5 * 60_000;
// Origin was asked for a commit and this clone still lacks it. It hardly ever comes without other news.
export const HOURLY = 60 * 60_000;
// Nothing stayed open. Only what nobody thought of is found then.
export const DAILY = 24 * 60 * 60_000;

export const failed = (why: string, again = SOON): SettleEnding => ({ end: "failed", why, again: Math.min(again, SOON) });
