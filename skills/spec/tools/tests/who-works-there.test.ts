import { afterEach, beforeEach, expect, test } from "bun:test";
import { planCommand } from "../commands/plan";
import type { CrewRun, Worker } from "../crew/rules/crews";
import type { Claim } from "../claims/claim";
import { gitAt } from "../core/git";
import { holdInHub } from "./claims-in-hub";
import { joinDeps } from "./command-deps";
import { claim } from "./factories";
import { crewsAt, hubFolder, valueOf } from "./hub-fixture";
import { revisionFixture } from "./revision-fixture";
import { createTree, type Tree } from "./tree";

// What the author of a plan change reads about the people on its phases.

const OVERSEER = "0e1f2a3b-0000-4000-8000-000000000001", CLOUD = "cloud-1a2b3c4d";
let tree: Tree, home: ReturnType<typeof hubFolder>, before: string | undefined;
beforeEach(() => {
  [tree, home, before] = [createTree(), hubFolder(), process.env.SPEC_HUB];
  process.env.SPEC_HUB = home.root;
});
afterEach(() => {
  if (before === undefined) delete process.env.SPEC_HUB;
  else process.env.SPEC_HUB = before;
  tree.cleanup();
  home[Symbol.dispose]();
});

async function reviewed() {
  const fixture = revisionFixture(tree), crews = crewsAt(home.open(), fixture.commonDir), { project, commonDir } = crews;
  const revise = (name: string, value: string, env = {}, ...more: string[]) =>
    planCommand(tree.root, ["revise", "alpha", "--file", tree.write(name, value), ...more], joinDeps({ ...fixture, env }));
  const preview = await revise("draft.json", JSON.stringify({ planVersion: 1, changes: [{ setPhase: { phase: "2", fields: { title: "Collect" } } }] }));
  const hold = (held: Claim) => holdInHub(gitAt(tree.root, fixture.runner), held);
  function inTheCloud(run: Partial<CrewRun> = {}) {
    const worker: Worker = { id: "1a2b3c4d-0000-4000-8000-000000000000", project, run: "r", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: 1,
      state: "started", session: CLOUD, cloud: { branch: "cloud/alpha-2" } };
    valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: [worker], runs: [{ id: "r", project, commonDir, spec: "alpha", overseer: OVERSEER, runner: "anton", state: "running", workers: 1, babysitters: 1, startedAt: 1, ...run }] } })));
    // Its claim was taken on this computer.
    hold(claim({ phase: "2", sessionId: CLOUD }));
  }
  return { ...fixture, hold, inTheCloud, apply: (session?: string) => revise("preview.json", preview, session && { CLAUDE_CODE_SESSION_ID: session }, "--apply") };
}

const CONFIRMED = expect.stringMatching(/^plan: revision confirmed/);

test("the overseer of a worker in the cloud gets the command that reaches it, and anybody else the overseer to ask", async () => {
  const { inTheCloud, apply } = await reviewed();
  inTheCloud();
  expect((await apply(OVERSEER)).split("\n")).toEqual([expect.stringContaining(`crew message ${CLOUD} "<what changed>" --spec alpha`), CONFIRMED]);
  const others = (await apply()).split("\n");
  expect(others).toEqual([expect.stringContaining(`Ask its overseer, session ${OVERSEER}`), CONFIRMED]);
  expect(others[0]).not.toContain("crew message");
  inTheCloud({ overseer: undefined });
  expect((await apply())).toContain("nobody directs that crew now");
});

test("a retry after a lost reply names who works there too, and the author's own phase is left out", async () => {
  const { record, hold, apply } = await reviewed();
  hold(claim({ phase: "2", sessionId: OVERSEER }));
  const push = record.push;
  record.push = (commit, lease) => {
    push(commit, lease);
    record.offline = true;
    return { kind: "offline", reason: "reply lost" };
  };
  expect(await apply()).toMatch(/^plan: publication unconfirmed/);
  record.offline = false;
  expect((await apply()).split("\n")).toEqual([expect.stringContaining("They hear of the change as news."), CONFIRMED]);
  expect((await apply(OVERSEER)).split("\n")).toEqual([CONFIRMED]);
});

test("a change is saved when nobody can tell who works there, and says so", async () => {
  const { apply } = await reviewed();
  tree.write(".git/spec-board/crew/reservations.json", "{}");
  expect((await apply()).split("\n")).toEqual([expect.stringContaining("Others may work there too"), CONFIRMED]);
});
