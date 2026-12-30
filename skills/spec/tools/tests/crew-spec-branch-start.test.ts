import { describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { branchHistory } from "../crew/branch-history";
import { askedOrigin } from "../crew/origin-branches";
import { cutSpecBranch, existingSpecBranches, isSpecBranchName, specBranchRefusal, startPlan, type ExistingBranch, type StartSeen } from "../crew/spec-branch-start";
import { startSpecBranch } from "../commands/crew/spec-branch";
import { bannerLine } from "../plan/banner";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { boardGraph } from "../ready/board-graph";
import { blobVersion } from "../record/document";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, releaseRequest, specDoc } from "./record-factories";
import { publishedBranch, strictRunner, type CannedRuns } from "./stub-runner";

const SPEC = "checkout";
const CUT = "c0ffee1234567890";
const INTENT = { spec: SPEC, cutFrom: CUT, shipAlone: ["D"] };
const OLD_LANE: ExistingBranch = { branch: "feat/checkout-pr-a", where: ["origin", "tree"] };

function record(spec: Partial<SpecDoc> = {}, phases: PhaseDoc[] = [phaseDoc({ id: "1", pr: "A" }), phaseDoc({ id: "2", pr: "D" })]) {
  return viewOf({
    [specDocPath(SPEC)]: specDoc({ name: SPEC, phases: phases.map((phase) => phase.id), ...spec }),
    ...Object.fromEntries(phases.map((phase) => [phaseDocPath(SPEC, phase.id), phase])),
  });
}

describe("specBranchRefusal", () => {
  const world = { spec: SPEC, specBranch: { cutFrom: CUT, shipAlone: ["D"] }, existing: [], graph: boardGraph(record()) };

  test("a spec off the record can't start the mode", () => {
    expect(specBranchRefusal({ ...world, plan: undefined })).toBe(`${SPEC} is not on the board; spec-branch mode needs the record (spec.ts join ${SPEC})`);
  });

  test("names every old branch and where it is", () => {
    const plan = { spec: specDoc({ name: SPEC, phases: ["1"] }), phases: [phaseDoc({ id: "1", pr: "A" })] };
    const existing = [OLD_LANE, { branch: "feat/checkout", where: ["local branch" as const] }];
    expect(specBranchRefusal({ ...world, specBranch: { cutFrom: CUT, shipAlone: [] }, plan, existing })).toBe(
      "feat/checkout-pr-a already exists (origin, tree); remove or merge it first; feat/checkout already exists (local branch); remove or merge it first",
    );
  });
});

describe("isSpecBranchName", () => {
  test("the spec branch and its lanes, not another spec's", () => {
    expect(["feat/checkout", "feat/checkout-pr-a", "feat/checkout-v2", "feat/checkout-v2-pr-a", "main"].filter((branch) => isSpecBranchName(SPEC, branch))).toEqual(["feat/checkout", "feat/checkout-pr-a"]);
  });
});

describe("startPlan", () => {
  const run = (view: ReturnType<typeof record>, existing: ExistingBranch[] = []) => {
    const seen: StartSeen[] = [];
    return { result: startPlan(INTENT, existing, (each) => seen.push(each))(view), seen };
  };

  test("mode off and nothing in the way: started, written", () => {
    const { result, seen } = run(record());
    expect(seen).toEqual([{ kind: "started", cutFrom: CUT }]);
    expect("ops" in result && result.ops.length).toBe(2);
  });

  test("refuses the layout that causes a loop only while another one avoids it", () => {
    const start = (shipAlone: string[], phases: PhaseDoc[]) => startPlan({ ...INTENT, shipAlone }, [], () => {})(record({ layout: 5 }, phases));
    const check = phaseDoc({ id: "1a", code: false, needsMerged: ["1"] });
    const waiting = [phaseDoc({ id: "1", pr: "A" }), check, phaseDoc({ id: "2", pr: "B", needs: ["1a"] })];
    expect(start([], waiting)).toEqual({ refused: expect.stringMatching(/merge 1 .*--ship-alone A instead/) });
    expect(start(["A"], waiting)).toHaveProperty("ops");
    // The check and its producer share one group, so no choice helps: the rest of the plan still starts.
    const stuck = [phaseDoc({ id: "1", pr: "A" }), phaseDoc({ id: "1b", pr: "A", needsMerged: ["1"] }), phaseDoc({ id: "2", pr: "B" })];
    expect(start([], stuck)).toHaveProperty("ops");
  });

  test("a loop through another plan on the board is found at the start", () => {
    const own = [phaseDoc({ id: "1", pr: "A" }), phaseDoc({ id: "2", pr: "B", needs: ["billing#4"] })];
    const billing = joinedDocs("billing", [phaseDoc({ id: "4", pr: "Z", needsMerged: ["checkout#1"] })], { layout: 5 });
    const view = viewOf({ ...joinedDocs(SPEC, own), ...billing });
    expect(startPlan({ ...INTENT, shipAlone: [] }, [], () => {})(view)).toEqual({ refused: expect.stringContaining("billing#4") });
    expect(startPlan({ ...INTENT, shipAlone: ["A"] }, [], () => {})(view)).toHaveProperty("ops");
  });

  test("mode on: a takeover, with the recorded cut and no checks", () => {
    const { result, seen } = run(record({ specBranch: { cutFrom: "0ld5ha", shipAlone: ["D"] } }), [OLD_LANE]);
    expect(result).toEqual({ unchanged: true });
    expect(seen).toEqual([{ kind: "taken-over", cutFrom: "0ld5ha" }]);
  });

  test("an old lane branch refuses the start and nothing is seen", () => {
    const { result, seen } = run(record(), [OLD_LANE]);
    expect(result).toEqual({ refused: "feat/checkout-pr-a already exists (origin, tree); remove or merge it first" });
    expect(seen).toEqual([]);
  });
});

describe("existingSpecBranches", () => {
  const branchesNow = (runner: Runner) => {
    const git = gitAt("/nowhere", runner);
    return existingSpecBranches(git, askedOrigin(git, "/nowhere", { run: async () => { throw Error("no PRs asked for"); } }), SPEC);
  };

  test("gathers the spec's branches from origin, local branches and trees", () => {
    const runner = strictRunner([
      [["git", "ls-remote", "--refs", "origin", "refs/heads/*"], { stdout: `aaa\trefs/heads/main\nbbb\trefs/heads/feat/checkout-pr-a\nccc\trefs/heads/feat/checkout-v2\n` }],
      [["git", "for-each-ref", "--format=%(refname:short)", "refs/heads/"], { stdout: "main\nfeat/checkout-pr-a\nfeat/checkout\n" }],
      [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: "worktree /nowhere/main\nHEAD aaa\nbranch refs/heads/main\n\nworktree /nowhere/lane\nHEAD bbb\nbranch refs/heads/feat/checkout-pr-a\n\n" }],
    ]);
    expect(branchesNow(runner)).toEqual({
      ok: true,
      value: [
        { branch: "feat/checkout-pr-a", where: ["origin", "local branch", "tree"] },
        { branch: "feat/checkout", where: ["local branch"] },
      ],
    });
  });

  test("origin not answering is a refusal, not an empty list", () => {
    const runner = strictRunner([[["git", "ls-remote", "--refs", "origin", "refs/heads/*"], { code: 128, stderr: "fatal: unable to access" }]]);
    const found = branchesNow(runner);
    expect(found.ok).toBe(false);
  });
});

test("after a squash merge the branch may start again, unless it holds a later commit or the merge is not on main", async () => {
  const id = (name: string) => name.repeat(40), [cut, work, later, merge, elsewhere] = ["a", "b", "c", "d", "e"].map(id) as [string, string, string, string, string];
  const parents = new Map([[work, cut], [later, work], [merge, cut], [elsewhere, cut]]);
  const line = (tip: string | undefined): string[] => tip === undefined ? [] : [tip, ...line(parents.get(tip))];
  const git = gitAt("/nowhere", { run(argv) {
    const [verb] = argv.slice(1);
    if (verb === "merge-base") return { code: line(argv.at(-1)).includes(argv.at(-2)!) ? 0 : 1, stdout: "", stderr: "" };
    if (verb !== "rev-list") return { code: 0, stdout: "", stderr: "" };
    const [head = "", ...tips] = argv.slice(argv.indexOf("--ignore-missing") + 1).filter((word) => word !== "--not");
    return { code: 0, stdout: tips.flatMap(line).includes(head) ? "" : head + "\n", stderr: "" };
  } });
  const again = async (tip: string, mergeCommit: string) => {
    const pr = { number: 7, branch: "feat/checkout", state: "MERGED" as const, draft: false, url: "", headRefOid: work, mergeCommit };
    const origin = { names: () => ({ ok: true as const, value: [] }), tip: () => ({ ok: true as const, value: tip }), prs: async () => ({ ok: true as const, value: [pr] }) };
    const history = await branchHistory(git, origin, merge, SPEC, [{ branch: "feat/checkout", where: ["origin"] }]);
    return "reason" in history ? history.reason : history.isolated;
  };
  expect(await again(work, merge)).toBe(true);
  expect(await again(later, merge)).toBe("Unverified work on origin/feat/checkout");
  expect(await again(work, elsewhere)).toBe("Unverified work on origin/feat/checkout");
});

describe("cutSpecBranch", () => {
  test("pushes the cut create-only to feat/<spec>", () => {
    const runner = strictRunner([
      [["git", "push", "--porcelain", "--no-verify", "--force-with-lease=refs/heads/feat/checkout:", "origin", `${CUT}:refs/heads/feat/checkout`], { stdout: `*\t${CUT}:refs/heads/feat/checkout\t[new branch]\nDone\n` }],
    ]);
    expect(cutSpecBranch(gitAt("/nowhere", runner), SPEC, CUT)).toEqual({ kind: "pushed" });
  });
});

describe("startSpecBranch", () => {
  const MAIN = "b".repeat(40);
  // Strict: a push nobody listed fails the test.
  async function start({ spec = {}, settings = "docs: main\nboard:\n  record: on", old = "", offline = false, answers = [] }: { spec?: Partial<SpecDoc>; settings?: string; old?: string; offline?: boolean; answers?: CannedRuns } = {}) {
    const files = [[SETTINGS_FILE, `---\n${settings}\n---\n`], [`docs/specs/${SPEC}/CLAUDE.md`, "---\nstatus: active\n---\n"], [`docs/specs/${SPEC}/progress.md`, `# Checkout\n\n${bannerLine("2026-12-01")}\n`]].map(([path, text = ""]) => ({ path, text, id: blobVersion(text) }));
    const runner = strictRunner([
      ...answers,
      ...publishedBranch("main", MAIN),
      [["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main\n" }],
      [["git", "remote", "get-url", "origin"], { code: 2 }],
      [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: "/nowhere/.git" }],
      [["git", "rev-parse", "--show-prefix"], {}],
      [["git", "ls-tree", "-r", "--full-tree", "-z", MAIN], { stdout: files.map(({ path, id }) => `100644 blob ${id}\t${path}\0`).join("") }],
      [["git", "cat-file", "--batch"], { stdout: files.map(({ text, id }) => `${id} blob ${Buffer.byteLength(text)}\n${text}\n`).join("") }],
      [["git", "ls-remote", "--refs", "origin", "refs/heads/*"], { stdout: old }],
      [["git", "for-each-ref", "--format=%(refname:short)", "refs/heads/"], {}],
      [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: `worktree /nowhere\nHEAD ${MAIN}\nbranch refs/heads/main\n` }],
    ]);
    const port = fakeRecord();
    seedRecord(port, joinedDocs(SPEC, [phaseDoc({ id: "1", pr: "A" })], { joinedFrom: MAIN, ...spec }));
    const before = port.tip;
    port.offline = offline;
    const started = await startSpecBranch("/nowhere", { runner, env: {}, now: () => new Date("2026-12-23T08:00:00Z"), seams: { recordPorts: () => ({ port, read: fakeRecordReadPort(port), changes: fakeChanges(port) }) } }, SPEC, []);
    if (spec.specBranch || spec.release) {
      const probes = runner.calls.filter(args => args[1] === "ls-remote").map(args => args.at(-1));
      expect(probes).toEqual(["refs/heads/main", ...spec.release ? [] : ["refs/heads/feat/" + SPEC]]);
    }
    return { started, wrote: port.tip !== before };
  }
  const push = ["git", "push", "--porcelain", "--no-verify", `--force-with-lease=refs/heads/feat/${SPEC}:`, "origin", `${MAIN}:refs/heads/feat/${SPEC}`];

  test.each([0, 1, 128])("restart uses only the exact published cut and requires ancestry (exit %i)", async code => {
    const head = "feat/" + SPEC, tip = "d".repeat(40);
    const result = await start({
      spec: { specBranch: { cutFrom: MAIN, shipAlone: [] } },
      answers: [
        [["git", "ls-remote", "--refs", "origin", "refs/heads/*"], { code: 128 }],
        ...publishedBranch(head, tip),
        [["git", "--no-replace-objects", "merge-base", "--is-ancestor", MAIN, tip], { code }],
      ],
    });
    expect(result).toMatchObject({ started: { ok: code === 0, lines: [expect.stringContaining(code ? "recorded base" : "already on")] }, wrote: false });
  });

  test.each([{ code: 128 }, { stdout: "malformed" }, { stdout: "" }])("only confirmed absence permits a new cut (%j)", async reply => {
    const head = "feat/" + SPEC;
    const missing = reply.stdout === "";
    const result = await start({
      spec: { specBranch: { cutFrom: MAIN, shipAlone: [] } },
      answers: [
        [["git", "ls-remote", "--refs", "origin", "refs/heads/" + head], reply],
        ...publishedBranch(head, MAIN),
        ...missing ? [[push, { stdout: `*\t${MAIN}:refs/heads/${head}\t[new branch]\nDone\n` }] as const] : [],
      ],
    });
    expect(result).toMatchObject({ started: { ok: missing }, wrote: false });
  });

  test("writes the mode and cuts the branch", async () => {
    expect(await start({ answers: [[push, { stdout: `*\t${MAIN}:refs/heads/feat/${SPEC}\t[new branch]\nDone\n` }]] })).toEqual({ started: { ok: true, lines: [`Spec branch: feat/${SPEC} cut from main bbbbbbb`] }, wrote: true });
  });

  test("a push nobody confirmed starts no crew", async () => {
    expect(await start({ answers: [[push, { code: 1, stderr: "timed out" }], [["git", "ls-remote", "--refs", "origin", "refs/heads/feat/" + SPEC], { code: 128 }]] })).toEqual({ started: { ok: false, lines: [expect.stringContaining("No worker started")] }, wrote: true });
  });

  test.each([
    ["the board is off", { settings: "docs: main\nboard: { record: off }" }, "The board is off here"],
    ["published docs stay on the branch", { settings: "docs: branch\nboard: { record: on }" }, "docs: branch"],
    ["published board settings are invalid", { settings: "board: { record: invalid }" }, "board.record"],
    ["the record can't be read", { offline: true }, "origin unreachable"],
    ["an old lane is there", { old: "aaa\trefs/heads/feat/checkout-pr-a\n" }, "feat/checkout-pr-a already exists (origin)"],
  ])("refuses and changes nothing when %s", async (_, given, reason) => {
    expect(await start(given)).toEqual({ started: { ok: false, lines: [expect.stringContaining(reason)] }, wrote: false });
  });

  test("a release somebody asked for is carried on, without another branch", async () => {
    expect(await start({ spec: { release: releaseRequest() } })).toEqual({ started: { ok: true, lines: [expect.stringContaining("This run carries on with it")] }, wrote: false });
  });
});
