import { bringUpToDate } from "../sync/bring-up-to-date";
import { isolatedAsyncRunner, isolatedRunner } from "./git-repo";
import { cannedGh } from "./stub-runner";

const GITHUB = cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]);

// The dispatcher does this before a command reads the board. A test that calls the command itself does it here.
export const roundFor = (dir: string, now: Date) => bringUpToDate(dir, { runner: isolatedRunner, asyncRunner: GITHUB }, { every: 0, now: () => now.getTime() });
