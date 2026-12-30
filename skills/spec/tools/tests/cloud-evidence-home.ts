import { expect, test } from "bun:test";
import { cloudSteps } from "../commands/crew/cloud-steps";
import type { Worker } from "../crew/rules/crews";
import { valueOf } from "./hub-fixture";
import { cloudLane, integration, type Apart } from "./cloud-lane";
import { recordPhase } from "./joined-repo";

// Part of cloud-launch.git.test.ts: a setup or check phase in the cloud, from its own branch to its end.

const LANE = "work/alpha/2", CLOUD = "cloud/alpha-2-5e7";

// The cloud takes no such phase by itself yet, so this does what its launch would, without the brief.
async function started(it: ReturnType<typeof cloudLane>, { work }: Apart) {
  const { crews, deps, root } = it, placed = valueOf(await deps.place!("alpha", "2", {}));
  if (!("path" in placed)) throw Error("no folder");
  expect(placed.branch).toBe(LANE);
  const steps = cloudSteps({ crews, root, deps, mainFolder: () => root, folder: async () => { throw Error("it is placed"); }, toldTo: () => ({ hold: false, notes: [], instructions: [] }), objection: async () => undefined });
  const worker: Worker = { id: "5e7a0000", project: crews.project, run: "crew", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: Date.now(), sentAt: Date.now(),
    state: "started", session: "cloud-5e7a0000", cwd: placed.path, branch: LANE, launch: { work }, cloud: { branch: CLOUD, session: "session_Lane" } };
  valueOf(await steps.claim(worker));
  const base = valueOf(await steps.publish(worker));
  valueOf(await steps.cut(worker, { ...worker.cloud!, base }));
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: [{ ...worker, claimedAt: Date.now(), launch: { work, head: base }, cloud: { ...worker.cloud!, base } }] } })));
}

test.each([{ work: "check", hasShared: false }, { work: "setup", hasShared: true }] as const)("evidence comes home from the cloud: $work, shared branch: $hasShared", async (apart) => {
  using it = cloudLane(false, false, apart);
  await started(it, apart);
  const shared = it.remote(integration), machine = it.repo.clone("machine");
  machine.git("checkout", "-q", CLOUD);
  const says = (...paragraphs: string[]) => {
    machine.git("add", "-A");
    machine.git("commit", "-q", "--allow-empty", ...paragraphs.flatMap((each) => ["-m", each]));
    machine.git("push", "-q", "origin", "HEAD");
    return machine.git("rev-parse", "HEAD");
  };
  says("Arrive", "Spec-Session: session_Lane");
  // Git reads no note without an empty line before it.
  says("Look at the page", "It shows March.\nSpec-Evidence: 2.1");
  await it.tick();
  expect(recordPhase(it.repo, "2").tasks[0]?.done).toBe(false);
  expect(it.messages).toEqual([expect.stringContaining("Spec-Evidence: 2.1")]);

  machine.write("docs/specs/alpha/ledger/INDEX.md", "# Ledger\n");
  machine.write("docs/specs/alpha/research/page.md", "# What the page shows\n");
  machine.write("probe.sh", "curl staging\n");
  const tip = says("What the page shows", "The price list shows March,\nalthough April was imported.", "Spec-Ack: 1\nSpec-Evidence: 2.1\nSpec-State: done\nCo-Authored-By: Claude <c@example.com>");
  const said = await it.tick();

  expect(it.rows()[0], said).toMatchObject({ state: "ended", leftWhy: "finished its phase" });
  expect(recordPhase(it.repo, "2").tasks[0]?.evidence).toMatch(new RegExp(`^The price list shows March, although April was imported\\. · cloud worker, \\d{4}-\\d\\d-\\d\\d, commit ${tip.slice(0, 7)}$`));
  const origin = (...args: string[]) => it.repo.git("--git-dir", it.repo.origin, ...args);
  expect(origin("show", "main:docs/specs/alpha/research/page.md")).toBe("# What the page shows");
  expect([origin("ls-tree", "--name-only", "main", "probe.sh"), origin("ls-tree", "--name-only", LANE, "probe.sh")]).toEqual(["", "probe.sh"]);
  expect(it.repo.git("merge-base", tip, it.remote(LANE))).toBe(tip);
  expect([it.remote(integration), origin("for-each-ref", "refs/heads/cloud")]).toEqual([shared, ""]);
  expect(said).toContain("alpha 2 finished · The price list shows March");
  expect(said).toContain(`1 file stays on ${LANE} and doesn't ship: probe.sh`);
  expect(it.claims()).toEqual([]);
  expect(await it.tick()).not.toContain("alpha 2");
}, 60_000);
