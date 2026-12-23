import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { claimCommand } from "../commands/claim";
import { placesInFiles } from "../commands/claim-files";
import { run as dispatch } from "../dispatch";
import { unlinkSync } from "node:fs";
import { joinCommand } from "../commands/join";
import { treesCommand } from "../commands/trees";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { pickupFor } from "../crew/pickup";
import { newRunFile } from "../crew/run-state";
import { dispatchLegacy } from "../runtime/legacy-writer";
import type { PlaceDeps } from "../trees/place";
import { crewDepsOn } from "./crew-fake-deps";
import { duringReservation } from "./crew-pickup-hold";
import { agent, env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";

export async function checkClaudePickup(root: string, cwd: string, deps: PlaceDeps) {
  const job = { ...agent("abcdef12", "working", "alpha execute 1"), cwd, sessionId: "abcdef12-1234-4567-8912-123456789abc" };
  const { runner, asyncRunner, claudeHome } = deps;
  const controller = crewDepsOn(runner, { env, asyncRunner, claudeHome, agents: () => ({ ok: true, value: [job] }),
    machine: { automatic: true, host: "mac", directory: () => join(deps.home, "machine") } });
  const store = unwrap(runFileStore(root, runner));
  const run = newRunFile({ runner: "spec-tests", started: "then", overseer: OWN, caps: { workers: 3, babysitters: 1 } });
  store.write(run);
  const attempt = unwrap(await admitBackground(store, controller, run, { kind: "execute", spec: "alpha", id: "1" }));
  expect(await attempt.bind(cwd)).toMatchObject({ ok: true });
  expect(await attempt.receipt(job.id!)).toBeTrue();
  const worker = { ...controller, env: { CLAUDE_CODE_SESSION_ID: job.sessionId } };
  const command = (args: string[], execute: (assigned?: string) => Promise<string>) =>
    dispatchLegacy(cwd, args, runner, execute, { refusal: "none", binding: pickupFor(cwd, args, worker) });
  const finish = await duringReservation(realpathSync(join(root, ".git")), runner);
  try {
    const args = ["context", "execute alpha 1"];
    const brief = await dispatchLegacy(cwd, args, runner, (assigned, worker) =>
      dispatch(args, cwd, { assigned, worker }), { refusal: "none", binding: pickupFor(cwd, args, worker) });
    expect(brief).toContain("1.1 item");
    expect(brief).toContain("Use normal placement and join");
    unlinkSync(brief.split("\n")[0]!.slice("Saved result: ".length));
    const place = ["place", "alpha", "1"];
    expect(await command(["trees", ...place], assigned => treesCommand(cwd, place, { ...deps, env: worker.env, assigned })))
      .toContain("existing");
    expect(await command(["join", "alpha"], () => joinCommand(cwd, ["alpha"], worker))).toContain("already on the board");
    const take = ["take", "alpha", "1"];
    expect(await command(["claim", ...take], () => claimCommand(cwd, take,
      { ...deps, env: worker.env, places: placesInFiles(realpathSync(cwd), worker), now: worker.now(), host: "mac" }))).toContain("claim: took");
  } finally { await finish(); }
}
