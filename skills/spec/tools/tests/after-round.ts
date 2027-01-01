import { bringUpToDate } from "../sync/bring-up-to-date";
import { isolatedAsyncRunner, isolatedRunner } from "./git-repo";
import { cannedGh } from "./stub-runner";

// What GitHub says: no PRs, or these of its second list, which also has the merged ones.
const github = (recent: readonly object[] = []) => cannedGh(isolatedAsyncRunner, [[["gh", "pr", "list", "--state", "all"], { stdout: JSON.stringify(recent) }], [["gh"], { stdout: "[]" }]]);

// The dispatcher does this before a command reads the board. A test that calls the command itself does it here.
export const roundFor = (dir: string, now: Date, recent?: readonly object[]) => bringUpToDate(dir, { runner: isolatedRunner, asyncRunner: github(recent) }, { every: 0, ...(recent && { pulls: 0 }), now: () => now.getTime() });

// What somebody runs in this clone, each time with what the remote has by then.
export const afterRound = <Given extends unknown[], T>(dir: string, command: (...given: Given) => T | Promise<T>) => async (...given: Given): Promise<T> => {
  await roundFor(dir, new Date());
  return command(...given);
};
