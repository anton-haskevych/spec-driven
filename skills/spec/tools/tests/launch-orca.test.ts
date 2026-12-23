import { afterEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { tabsInFiles } from "../commands/claim-files";
import { launchCommand } from "../commands/launch";
import type { RunResult } from "../core/run";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { readReservations } from "../crew/machine-participants";
import { fastCrewDeps } from "./crew-fake-deps";
import { env } from "./crew-tick-fast";
import { claim } from "./factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree.cleanup());

const ORCA = "/orca";

function setup(opened: Partial<RunResult> = {}) {
  tree = createTree("launch-orca-");
  const root = realpathSync(tree.root);
  mkdirSync(join(root, ".git"));
  const crew = fastCrewDeps(root, { env, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
  const orca = stubRunner([[[ORCA, "agent", "launch"], opened]]);
  const rows = () => readReservations(join(root, ".git"));
  const launch = () => launchCommand(root, ["execute", "work", "2"], {
    env: { ...env, ORCA_CLI_COMMAND: ORCA }, runner: orca, tabs: tabsInFiles(root, crew, true),
    place: async () => {
      expect(rows()).toContainEqual(expect.objectContaining({ state: "starting" }));
      return { ok: true, value: { kind: "found", path: root, branch: "feat/work" } };
    },
  });
  const as = (session: string) => ({ ...crew, env: { CLAUDE_CODE_SESSION_ID: session } });
  return { root, launch, rows, as, calls: orca.calls };
}

test("a chat claims the phase it was opened for under the id Orca gave it, and releases it", async () => {
  const f = setup();
  expect(await f.launch()).toContain("Launched: orca — work execute 2");
  const chat = f.as("named-by-orca");
  expect(await startIndependent(f.root, chat, "work", "2", true)).toMatchObject({ ok: true });
  expect(f.rows()).toMatchObject([{ session: { id: "named-by-orca" }, reservation: { cwd: f.root } }]);
  expect((await startIndependent(f.root, f.as("another"), "work", "2", true)).ok).toBeFalse();
  expect(await releaseIndependent(f.root, chat, "work", ["2"])).toBeTrue();
  expect(f.rows()).toEqual([]);
});

test("the line handed over when Orca cannot open the chat works in any terminal", async () => {
  const f = setup({ code: 1, stderr: "no workspace" });
  const report = await f.launch();
  expect(report).toContain("run this in a new terminal");
  const session = report.match(/--session-id (\S+)/)?.[1] ?? "typed-by-hand";
  expect(await startIndependent(f.root, f.as(session), "work", "2", true)).toMatchObject({ ok: true });
});

for (const holder of ["reservation", "claim"] as const) test(`no chat opens in a checkout held by another session's ${holder}`, async () => {
  const f = setup();
  if (holder === "reservation") expect(await startIndependent(f.root, f.as("peer"), "other", "1", true)).toMatchObject({ ok: true });
  else tree.write(".git/spec-board/claims/other#1.json", JSON.stringify(claim({ spec: "other", phase: "1", sessionId: "peer", workspace: f.root })));
  const before = f.rows();
  expect(await f.launch()).toBe("launch: checkout already reserved or changed");
  expect(f.calls.filter(([program]) => program === ORCA)).toEqual([]);
  expect(f.rows()).toEqual(before);
});
