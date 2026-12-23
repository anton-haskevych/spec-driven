import { bringUpToDate } from "../sync/bring-up-to-date";
import { isolatedAsyncRunner, isolatedRunner } from "./git-repo";
import { cannedGh } from "./stub-runner";

const GITHUB = cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]);

// The dispatcher does this before a command reads the board. A test that calls the command itself does it here.
export const roundFor = (dir: string, now: Date) => bringUpToDate(dir, { runner: isolatedRunner, asyncRunner: GITHUB }, { every: 0, now: () => now.getTime() });

// What somebody runs in this clone, each time with what the remote has by then.
export const afterRound = <Given extends unknown[], T>(dir: string, command: (...given: Given) => T | Promise<T>) => async (...given: Given): Promise<T> => {
  await roundFor(dir, new Date());
  return command(...given);
};
