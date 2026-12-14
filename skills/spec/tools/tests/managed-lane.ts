import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { claimRef } from "../claims/remote-payload";
import { managedOwnership, previewOwnership } from "../commands/managed-ownership";
import type { Runner } from "../core/run";
import { prepareManagedLane, reviewManagedLane, sendManagedLane, type LaneDeps, type LaneRequest } from "../publish/managed-lane";
import { preparePublication } from "../publish/managed-handoff";
import { claimDeps } from "./claims-managed-fixture";
import { seedLane, laneCommands, laneValue as value } from "./lane-seed";
import type { WorkingCopy } from "./git-repo";

interface Setup {
  repo(): WorkingCopy;
  runner: Runner;
  landOn(branch: string, file: string, content: string): void;
}

const timeout = 60_000;
async function claimed(setup: Setup, spec: string, docs: LaneRequest["docs"] = "branch") {
  const repo = setup.repo();
  const dir = realpathSync(repo.dir);
  const { branch, specBranch, recordHead, cutFrom } = seedLane(repo, setup, spec, docs);
  const head = () => repo.git("rev-parse", "HEAD");
  const claims = claimDeps(dir, setup.runner);
  const deps: LaneDeps = {
    ...claims,
    verifyWriter: (verify) => verify(),
    commands: laneCommands(spec),
    decision: { async authorize() { return "approved"; }, async approved(_, pin) { return pin === "approved"; } },
    async read() {
      const read = await claims.read();
      if (read.ok) {
        const inputs = read.value;
        const state = inputs.baseStates.get("alpha");
        if (!state) throw Error("missing test state");
        inputs.baseStates = new Map([[spec, { ...state, spec: { name: spec, dir: dir + "/docs/specs/" + spec } }]]);
        inputs.worktrees = inputs.worktrees.map((tree) => ({ ...tree, branch, head: head() }));
      }
      return read;
    },
  };
  const target = { spec, phase: "1" };
  expect(value(await managedOwnership(dir, { ...target, action: "take" }, deps))).toBe("taken");
  const expected = value(await previewOwnership(dir, { ...target, action: "release" }, deps));
  const input: LaneRequest = { ...target, group: "A", head: head(), mergeDate: new Date().toISOString(), docs, defaultBranch: "main", recordHead, expected };
  const remote = (name: string) => repo.git("ls-remote", "--refs", "origin", "refs/heads/" + name).split("\t")[0];
  const retained = () => expect(repo.git("ls-remote", "--refs", "origin", claimRef(spec, "1"))).toStartWith(expected.remote!.sha);
  return { repo, dir, deps, input, branch, specBranch, head, remote, retained, cutFrom };
}

export function managedLaneChecks(setup: Setup) {
  sendChecks(setup);
  reviewCheck(setup);
  refusalChecks(setup);
  driftChecks(setup);
  interruptionCheck(setup);
}

function sendChecks(setup: Setup) {
  test("managed lane merges both tips, requires gates on that commit and reconciles a lost response once", async () => {
    const { dir, deps, input, specBranch, branch, head, remote, retained } = await claimed(setup, "managed");
    setup.landOn(specBranch, "managed/spec", "other lane");
    setup.landOn("main", "managed/main", "new main");
    const prepared = value(await prepareManagedLane(dir, input, deps));
    expect(prepared.request.head).toBe(head());
    expect(head()).not.toBe(input.head);
    expect(prepared.gates).toEqual(["full", "unit"]);
    const stale: LaneDeps = { ...deps, commands: new Map() };
    expect(await sendManagedLane(dir, prepared, stale)).toMatchObject({ ok: false, reason: expect.stringContaining("gates") });
    expect((await sendManagedLane(dir, { ...prepared, gates: [] }, deps)).ok).toBeFalse();
    expect(remote(branch)).toBe("");
    let pushes = 0;
    const lost: Runner = { run(argv, options) {
      const answer = setup.runner.run(argv, options);
      if (argv[1] !== "push") return answer;
      pushes++;
      return { code: 1, stdout: "", stderr: "lost" };
    } };
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(value(await sendManagedLane(dir, prepared, { ...deps, runner: lost }))).toMatchObject({ kind: "reconciled", claim: "retained" });
      expect(pushes).toBe(1);
      expect(remote(branch)).toBe(head());
      expect(remote(specBranch)).toBe(head());
      expect(remote("main")).toBe(prepared.tips.main);
      retained();
    }
  }, timeout);
}

function reviewCheck(setup: Setup) {
  test("a reviewed merge-back keeps the lane untouched through preview and refuses a changed remote", async () => {
    const { dir, deps, input, specBranch, branch, head, remote, retained, repo } = await claimed(setup, "reviewed");
    setup.landOn(specBranch, "shared/new", "incoming work");
    const prior = head();
    const review = value(await reviewManagedLane(dir, input, deps));
    expect(review.branch).toBe(branch);
    expect(review.specBranch).toBe(specBranch);
    expect(review.changes).toContain("shared/new");
    expect(review.gates).toEqual(["unit"]);
    expect(head()).toBe(prior);
    expect(repo.git("status", "--porcelain")).toBe("");
    const refuse = await prepareManagedLane(dir, input, deps, () => false);
    expect(refuse.ok).toBeFalse();
    expect(head()).toBe(prior);
    const changed = await prepareManagedLane(dir, input, deps, current => {
      expect(current).toEqual(review);
      setup.landOn("main", "shared/next", "raced update");
      return true;
    });
    expect(changed.ok).toBeFalse();
    expect(head()).toBe(prior);
    expect(remote(branch)).toBe("");
    retained();
    const next = value(await reviewManagedLane(dir, input, deps));
    expect(next.tips.main).not.toBe(review.tips.main);
    expect(next.changes.sort()).toEqual(["shared/new", "shared/next"]);
    const prepared = value(await prepareManagedLane(dir, input, deps, current => current.tree === next.tree));
    expect(head()).toBe(prepared.request.head);
    expect(repo.git("rev-parse", "HEAD^{tree}")).toBe(next.tree);
    expect(remote(branch)).toBe("");
    expect(remote(specBranch)).toBe(next.tips.spec);
    expect(remote("main")).toBe(next.tips.main);
    retained();
  }, timeout);
}

function interruptionCheck(setup: Setup) {
  test("an unchanged destination ref racing a lane send prevents confirmation or a second push", async () => {
    const { dir, deps, input, branch, head, remote, retained } = await claimed(setup, "managed-default");
    const prepared = value(await prepareManagedLane(dir, input, deps));
    let pushes = 0;
    const runner: Runner = { run(argv, options) {
      if (argv.includes("--atomic") && argv.includes("push") && ++pushes === 1)
        setup.landOn("main", "managed-default/moved", "racing default");
      return setup.runner.run(argv, options);
    } };
    for (let i = 0; i < 2; i++) {
      expect((await sendManagedLane(dir, prepared, { ...deps, runner })).ok).toBeFalse();
      expect(remote(branch)).toBe(head());
      expect(pushes).toBe(1);
      retained();
    }
  }, timeout);
  test("a writer gate lost after push withholds confirmation until the same reservation is verified", async () => {
    const { dir, deps, input, branch, remote, retained } = await claimed(setup, "managed-late");
    const prepared = value(await prepareManagedLane(dir, input, deps));
    let sent = false;
    const runner: Runner = { run(argv, options) {
      const result = setup.runner.run(argv, options);
      if (argv[1] === "push") sent = true;
      return result;
    } };
    const interrupted: LaneDeps = {
      ...deps, runner, verifyWriter: (verify) => sent ? { ok: false, reason: "writer unavailable" } : verify(),
    };
    const result = await sendManagedLane(dir, prepared, interrupted);
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("unconfirmed");
    expect(sent).toBeTrue();
    expect(remote(branch)).toBe(input.head);
    retained();
    expect(value(await sendManagedLane(dir, prepared, deps)).kind).toBe("reconciled");
    retained();
  }, timeout);
}

function refusalChecks(setup: Setup) {
  test("managed preparation rejects wrong group, stale claim, stale board and competing group reservations", async () => {
    const { dir, deps, input, head, remote, branch, retained, cutFrom } = await claimed(setup, "managed-scope");
    expect((await prepareManagedLane(dir, { ...input, group: "B" }, deps)).ok).toBeFalse();
    expect((await prepareManagedLane(dir, { ...input, recordHead: cutFrom }, deps)).ok).toBeFalse();
    const stale = structuredClone(input);
    stale.expected.local = { ...stale.expected.local!, record: { ...stale.expected.local!.record, claimGeneration: "previous" } };
    expect((await prepareManagedLane(dir, stale, deps)).ok).toBeFalse();
    const rival: LaneDeps = { ...deps, async read() {
      const read = await deps.read();
      if (read.ok) {
        const other = structuredClone(input.expected.local!);
        other.claim.phase = "2";
        delete other.claim.branch;
        const { branch, ...rest } = other.record;
        read.value.documents = [...read.value.documents, { ...other, record: { ...rest, phase: "2" } }];
      }
      return read;
    } };
    expect(await prepareManagedLane(dir, input, rival)).toMatchObject({ ok: false, reason: expect.stringContaining("claimant") });
    expect(head()).toBe(input.head);
    expect(remote(branch)).toBe("");
    retained();
  }, timeout);

  test("a conflict with main leaves the checkout at the original head and keeps the reservation", async () => {
    const { dir, deps, input, head, repo, specBranch, retained } = await claimed(setup, "managed-conflict");
    setup.landOn(specBranch, "managed-conflict/spec", "other lane");
    setup.landOn("main", "src/managed-conflict.ts", "different");
    expect(await prepareManagedLane(dir, input, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("conflict") });
    expect(head()).toBe(input.head);
    expect(repo.git("status", "--porcelain")).toBe("");
    retained();
  }, timeout);
}

function driftChecks(setup: Setup) {
  test("changed main and a racing spec branch prevent stale or partial lane publication", async () => {
    const { dir, deps, input, specBranch, branch, remote, retained, head } = await claimed(setup, "managed-race");
    const prepared = value(await prepareManagedLane(dir, input, deps));
    setup.landOn("main", "managed-race/new", "new main");
    expect(await sendManagedLane(dir, prepared, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("moved") });
    const next = value(await prepareManagedLane(dir, input, deps));
    const race: Runner = { run(argv, options) {
      if (argv[1] === "push") setup.landOn(specBranch, "managed-race/spec", "another lane");
      return setup.runner.run(argv, options);
    } };
    const result = await sendManagedLane(dir, next, { ...deps, runner: race });
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("unconfirmed");
    expect(remote(branch)).toBe("");
    expect(remote(specBranch)).not.toBe(head());
    expect(remote(specBranch)).not.toBe(prepared.tips.spec);
    retained();
  }, timeout);

  test("docs on main require the scoped snapshot builder and reject a code-bearing result", async () => {
    const { dir, deps, input, branch, specBranch, remote, cutFrom, retained } = await claimed(setup, "managed-docs", "main");
    const prepared = value(await prepareManagedLane(dir, input, deps));
    expect((await sendManagedLane(dir, prepared, deps)).ok).toBeFalse();
    const code: LaneDeps = { ...deps, preparePublication: () => ({ ok: true, value: { main: cutFrom, publish: input.head } }) };
    expect(await sendManagedLane(dir, prepared, code)).toMatchObject({ ok: false, reason: expect.stringContaining("unrelated") });
    expect(remote(branch)).toBe("");
    expect(remote(specBranch)).toBe(cutFrom);
    expect(remote("main")).toBe(cutFrom);
    retained();
    const scoped: LaneDeps = { ...deps, preparePublication };
    expect(value(await sendManagedLane(dir, prepared, scoped)).kind).toBe("published");
    expect(remote(branch)).toBe(input.head);
    expect(remote(specBranch)).toBe(input.head);
    const main = remote("main");
    expect(main).not.toBe(cutFrom);
    expect(main).not.toBe(input.head);
    expect(value(await sendManagedLane(dir, prepared, scoped)).kind).toBe("reconciled");
    expect(remote("main")).toBe(main);
    retained();
  }, timeout);
}
