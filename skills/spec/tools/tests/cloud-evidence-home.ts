import { expect, test } from "bun:test";
import { cloudLane, integration, ownLane, type Apart } from "./cloud-lane";
import { recordPhase } from "./joined-repo";

// Part of cloud-launch.git.test.ts: a setup or check phase in the cloud, from its own branch to its end.

// The crew sends a check by itself. Setup goes only when somebody names it.
async function started(it: ReturnType<typeof cloudLane>, { work }: Apart) {
  it.fill();
  const said = await it.tick();
  if (work === "check") return said;
  expect(it.sent, said).toEqual([]);
  return it.launch();
}

test.each([{ work: "check", hasShared: false }, { work: "setup", hasShared: true }] as const)("evidence comes home from the cloud: $work, shared branch: $hasShared", async (apart) => {
  using it = cloudLane(false, false, apart);
  const start = await started(it, apart);
  expect(it.rows(), start).toMatchObject([{ state: "started", branch: ownLane, launch: { work: apart.work } }]);
  expect(it.sent[0]!.prompt).toContain("## Work without code");
  // What needs this phase would go there next.
  it.fill(0);
  const shared = it.sent[0]!.shared, machine = it.repo.clone("machine");
  machine.git("checkout", "-q", it.rows()[0]!.cloud!.branch);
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
  expect([origin("ls-tree", "--name-only", "main", "probe.sh"), origin("ls-tree", "--name-only", ownLane, "probe.sh")]).toEqual(["", "probe.sh"]);
  expect(it.repo.git("merge-base", tip, it.remote(ownLane))).toBe(tip);
  expect([origin("for-each-ref", "--format=%(objectname)", `refs/heads/${integration}`), origin("for-each-ref", "refs/heads/cloud")]).toEqual([shared, ""]);
  expect(said).toContain("alpha 2 finished · The price list shows March");
  expect(said).toContain(`1 file stays on ${ownLane} and doesn't ship: probe.sh`);
  expect(it.claims()).toEqual([]);
  expect(await it.tick()).not.toContain("alpha 2");
}, 60_000);

test("a check still goes there when origin deleted the shared branch with its merged PR", async () => {
  using it = cloudLane(false, false, { work: "check", hasShared: true });
  it.repo.git("--git-dir", it.repo.origin, "update-ref", "-d", `refs/heads/${integration}`);
  it.fill();
  const said = await it.tick();
  expect(it.rows(), said).toMatchObject([{ state: "started", branch: ownLane }]);
}, 60_000);
