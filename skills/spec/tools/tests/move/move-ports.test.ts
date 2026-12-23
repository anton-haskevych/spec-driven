import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { crewStore } from "../../crew/crew-store";
import { moveCrews } from "../../crew/move/move-crews";
import { movePorts } from "../../crew/move/move-ports";
import { fastCrewDeps, type Agent } from "../crew-fake-deps";
import { hubFolder, valueOf } from "../hub-fixture";
import { createTree } from "../tree";
import { claudeRow, reservation, runNote } from "./old-crew-files";

const AT = new Date("2026-12-23T10:00:00Z");

test("a clone waits for the worker its host still shows, and moves with the lock older versions respect", async () => {
  using home = hubFolder();
  const tree = createTree("move-ports-");
  try {
    const root = realpathSync(tree.root), common = join(root, ".git");
    const row = (id: string) => reservation(common, { launchKey: "k" + id, run: "run-tags.md", spec: "tags", id, cwd: "/trees/" + id, dispatchedAt: "2026-12-23T01:00:00-08:00", checkout: {} });
    tree.write(".git/spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: [claudeRow(row("1"), "aaaaaaaa-1"), claudeRow(row("2"), "bbbbbbbb-1")] }));
    tree.write(".git/spec-board/crew/run-tags.md", runNote({ spec: "tags", overseer: "o1" }));
    const job = (id: string, state: Agent["state"]): Agent => ({ id: id.slice(0, 8), sessionId: id, cwd: "/trees", kind: "background", state });
    let agents = [job("aaaaaaaa-1", "working"), job("bbbbbbbb-1", "done")];
    const deps = fastCrewDeps(root, { now: () => AT, agents: () => ({ ok: true, value: agents }), gitAnswers: [
      [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree ${root}\nHEAD ${"a".repeat(40)}\nbranch refs/heads/main\n\n` }],
      [["git", "remote", "get-url", "origin"], { stdout: "git@github.com:org/crm.git\n" }],
      [["git", "rev-parse", "--verify", "--quiet", "refs/heads/feat/tags"], { stdout: "e".repeat(40) + "\n" }],
      [["git", "rev-list", "--count", "--first-parent", "--no-merges", "c".repeat(40) + ".." + "e".repeat(40)], { stdout: "3\n" }],
    ] });
    const hub = home.open();
    const store = crewStore(hub, () => []);
    const move = () => moveCrews(movePorts(hub, { deps, store, folderOf: () => root, doneTasks: () => ["2.1"] }, { machineFolder: join(root, "home") }), common, "own clone");

    expect(valueOf(await move()).heldUp).toStartWith("1 worker of the older version still runs here: phase 1 of tags.");
    expect(store.read().workers).toEqual([]);

    agents = agents.map((each) => ({ ...each, state: "done" as const }));
    expect(valueOf(await move())).toEqual({ lines: ["Moved to the hub. Restart the other open sessions."] });
    const { runs, workers } = store.read();
    expect(runs).toMatchObject([{ project: "github.com/org/crm", spec: "tags" }]);
    expect(workers.map(({ id, state, closing }) => ({ id, state, closing }))).toEqual(["k1", "k2"].map((id) => ({ id, state: "ended" as const, closing: { endHead: "e".repeat(40), ownCommits: 3, doneTasks: ["2.1"] } })));
  } finally { tree.cleanup(); }
});
