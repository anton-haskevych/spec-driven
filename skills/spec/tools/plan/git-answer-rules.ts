import { fullCommit } from "../core/commit";

// What is asked about a commit. Only what Git says, never what we make of it: two versions of the plugin share the answers.
// If the meaning of a question changes, it needs another name.
export type Question =
  // Is this commit in the history of the other one?
  | { asks: "in commit"; about: string; against: string }
  // The same of main. `against` is its name.
  | { asks: "on main"; about: string; against: string }
  // What a merge changed.
  | { asks: "paths changed"; about: string }
  // What a commit brings that neither `against` nor main has.
  | { asks: "paths added"; about: string; against: string };

export const questionKey = (question: Question) => JSON.stringify([question.asks, question.about, question.asks === "paths changed" ? "" : question.against]);

interface Asked {
  // Main as Git was asked about it.
  main: string;
  // All of the history is in the clone that answered. Asked only when it matters.
  isWhole(): boolean;
}

// How long an answer holds. "with main": while main is the one it was asked about. Undefined: nobody else may rely on it.
// A clone that is cut off somewhere says "no" too often, and lists added paths wrongly. It is right about the rest.
export function lastsFor(question: Question, answer: string, { main, isWhole }: Asked): "for good" | "with main" | undefined {
  if (!fullCommit(question.about)) return undefined;
  const isSure = () => answer === "yes" || isWhole();
  switch (question.asks) {
    case "paths changed": return "for good";
    case "in commit": return fullCommit(question.against) && isSure() ? "for good" : undefined;
    case "on main": return fullCommit(main) && isSure() ? "with main" : undefined;
    case "paths added": return fullCommit(question.against) && fullCommit(main) && isWhole() ? "with main" : undefined;
  }
}

// Whether an answer about an older main is also true of one that has everything of it. More on main can only take added paths away.
export function outlivesMain({ asks }: Question, answer: string, isNoCode: (paths: readonly string[]) => boolean): boolean {
  return asks === "on main" ? answer === "yes" : asks === "paths added" && isNoCode(pathsOf(answer));
}

export const pathsOf = (answer: string) => JSON.parse(answer) as string[];
