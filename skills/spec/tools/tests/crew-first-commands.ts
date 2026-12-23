import { expect } from "bun:test";
import { unlinkSync } from "node:fs";
import { dispatchWithCrews } from "../commands/crew/arriving-worker";
import { claimCommand } from "../commands/claim";
import { placesInHub } from "../commands/crew/phase-places";
import { joinCommand } from "../commands/join";
import { treesCommand } from "../commands/trees";
import type { Assignment } from "../crew/assignment";
import { projectCrews } from "../crew/project-crews";
import { run } from "../dispatch";
import type { PlaceDeps } from "../trees/place";
import { crewDepsOn } from "./crew-fake-deps";
import { hubFolder, valueOf } from "./hub-fixture";

// The first commands of a worker that its crew sent to this folder, for real up to its host.
export async function checkFirstCommands(root: string, cwd: string, deps: PlaceDeps) {
  const session = "abcdef12-1234-4567-8912-123456789abc", hub = hubFolder();
  const { runner, asyncRunner, claudeHome } = deps;
  const worker = crewDepsOn(runner, { env: { CLAUDE_CODE_SESSION_ID: session }, asyncRunner, claudeHome });
  const crews = valueOf(projectCrews(hub.open(), root, runner, () => worker.now().getTime()));
  const { project, commonDir } = crews;
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all,
    runs: [{ id: "r", project, commonDir, overseer: "overseer", runner: "spec-tests", state: "running", workers: 3, babysitters: 1, startedAt: 1 }],
    workers: [{ id: "w", project, run: "r", host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, state: "started", slot: 1, cwd, session: "abcdef12" }] } })));
  const command = (args: string[], act: (assignment?: Assignment) => Promise<string>) => dispatchWithCrews(crews, cwd, args, worker, act);
  try {
    const args = ["context", "execute alpha 1"];
    const brief = await command(args, (assignment) => run(args, cwd, { crews, ...(assignment && { assignment }) }));
    expect(brief).toContain("1.1 item");
    expect(brief).toContain("Use normal placement and join");
    unlinkSync(brief.split("\n")[0]!.slice("Saved result: ".length));
    const place = ["place", "alpha", "1"];
    expect(await command(["trees", ...place], (assignment) => treesCommand(cwd, place, { ...deps, env: worker.env, assigned: assignment?.cwd }))).toContain("existing");
    expect(await command(["join", "alpha"], () => joinCommand(cwd, ["alpha"], worker))).toContain("already on the board");
    const take = ["take", "alpha", "1"];
    expect(await command(["claim", ...take], () => claimCommand(cwd, take, { ...deps, env: worker.env, places: placesInHub(crews, cwd, worker), now: worker.now(), host: "mac" }))).toContain("claim: took");
    expect(crews.store.read().workers).toMatchObject([{ session, claimedAt: expect.any(Number), slot: 1 }]);
  } finally { hub[Symbol.dispose](); }
}
