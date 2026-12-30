import { expect, test } from "bun:test";
import { runForSession } from "../dispatch";
import { crewInHub } from "./crew-in-hub";
import { joinedFiles } from "./tree";

test("a command asks each folder only once which project it is", async () => {
  const f = await crewInHub();
  try {
    joinedFiles(f.tree, f.board().plans.joined("alpha")!.phases);
    const asked: (string | undefined)[] = [], { run } = f.deps.runner;
    f.deps.runner.run = (argv, options) => {
      if (argv.join(" ") === "git remote get-url origin") {
        asked.push(options?.cwd);
        return { code: 2, stdout: "", stderr: "error: No such remote 'origin'" };
      }
      return run(argv, options);
    };
    for (const command of [["list", "table", "--json"], ["graph", "alpha"], ["doctor", "alpha"], ["phase", "note", "alpha", "1"]]) {
      asked.length = 0;
      await runForSession(command, f.root, f.deps);
      expect(asked, command.join(" ")).not.toBeEmpty();
      expect(asked.toSorted(), command.join(" ")).toEqual([...new Set(asked)].toSorted());
    }
  } finally { f.cleanup(); }
});
