import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { createTree } from "./tree";
import { gitStub } from "./stub-runner";
import { withWorkspaceLease } from "../workspaces/coordination";
import { withPassWriters } from "../workspaces/pass-writer";

test.each([false, true])("an exited scheduling pass before reservation is recoverable (reacquired %s)", async resumed => {
  const tree = createTree();
  try {
    const repository = realpathSync(tree.root);
    const runner = gitStub({ commonDir: repository });
    const work = () => withWorkspaceLease(repository, runner, async verify => verify());
    const tool = (path: string) => JSON.stringify(join(import.meta.dir, path + ".ts"));
    const child = Bun.spawn([process.execPath, "-e", `
      import { withPassWriters } from ${tool("../workspaces/pass-writer")};
      import { betweenWrites } from ${tool("../workspaces/admission")};
      import { gitStub } from ${tool("stub-runner")};
      import { legacyEffect } from ${tool("../runtime/legacy-writer")};
      const repository = ${JSON.stringify(repository)};
      await withPassWriters(repository, "alpha", () => legacyEffect(repository, gitStub({ commonDir: repository }), async () => {
        if (${resumed}) await betweenWrites(async () => {});
        process.exit(42);
      }));
    `], { detached: true, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
    expect(await child.exited).toBe(42);
    expect((await withPassWriters(repository, "other", work)).ok).toBeFalse();
    expect((await withPassWriters(repository, "alpha", work)).ok).toBeTrue();
  } finally { tree.cleanup(); }
});
