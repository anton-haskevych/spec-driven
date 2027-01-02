// How a settle ended. Whoever starts the next one reads this and no text.
export interface SettleEnding {
  // "not here": this project or these tools release nothing. "waits": for a person, a release or a commit.
  end: "finished" | "not here" | "waits" | "failed";
  why?: string;
  // Specs that could not be judged or written, and why. The others were.
  unsure?: Readonly<Record<string, string>>;
  // A release can be decided at any moment, so the next read of the PRs is worth a look.
  nextRead?: boolean;
}

export const failed = (why: string): SettleEnding => ({ end: "failed", why });
