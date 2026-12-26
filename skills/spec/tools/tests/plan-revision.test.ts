import { gitAt } from "../core/git";
import { forgetClaims, holdInHub } from "./claims-in-hub";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { planCommand } from "../commands/plan";
import { phaseCommand } from "../commands/phase";
import { phaseDeps } from "./command-deps";
import { questionDocPath } from "../plan/kinds";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { fakeCheckout, joinDeps } from "./command-deps";
import { storeTaken } from "../claims/claim-store";
import { bookkeeping } from "../hub/change";
import { claim } from "./factories";
import { withCommits } from "./committed-tree";
import { fakeOrigin } from "./fake-origin";
import { hubFolder, valueOf } from "./hub-fixture";
import { STUB_ORIGIN } from "./stub-runner";
import { seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => {
  forgetClaims(gitAt(tree.root, fixture().runner));
  tree.cleanup();
});

function fixture() {
  withSettings(tree);
  tree.write(".git/HEAD", "");
  const commonDir = join(realpathSync(tree.root), ".git");
  // What origin has. Another machine's claim is a commit of its own there.
  const onOrigin = { listed: "", commits: "", asked: 0 };
  const checkout = fakeCheckout({ commonDir, answers: [
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { code: 1 }],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], { get stdout() { onOrigin.asked++; return onOrigin.listed; } }],
    [["git", "fetch", "-q", "--stdin", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin"], {}],
    [["git", "--no-replace-objects", "cat-file", "--batch"], { get stdout() { return onOrigin.commits; } }],
  ] });
  const phases = [
    phaseDoc({ gate: "outward", tasks: [task({ gate: true, text: "Gate: Publish" })] }),
    phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Hidden implementation detail" })] }),
  ];
  joinedFiles(tree, phases);
  seedRecord(checkout.record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT }) });
  const run = (...args: string[]) => planCommand(tree.root, args, joinDeps(checkout));
  return { ...checkout, run, phases, commonDir, onOrigin };
}

test("show distinguishes answered and pending gates and finds incoming deployment waits without expanding unrelated work", async () => {
  const { run, record, runner } = fixture();
  const consumer = phaseDoc({ needsDeployed: ["alpha#1"], tasks: [task({ gate: true, text: "Gate: Other" })] });
  joinedFiles(tree, [consumer], "beta");
  const question = questionDoc({ about: "alpha#1:1.1", kind: "gate", question: "Publish?" });
  const tip = seedRecord(record, {
    ...joinedDocs("beta", [consumer], { layout: RECORD_LAYOUT }),
    [questionDocPath("alpha", "q1")]: question,
    [questionDocPath("beta", "q1")]: { ...question, about: "beta#1:1.1", answer: { text: "Yes", by: "Editor", at: question.askedAt } },
  });
  tree.write("docs/specs/alpha/phases/phase-1.md", "- [x] Gate: Publish\n");
  holdInHub(gitAt(tree.root, runner), claim());
  const result = await run("show", "alpha", "--phase", "1", "--json");
  expect(result).toContain("beta Phase 1 needs-deployed alpha#1");
  expect(result).not.toContain("Hidden implementation detail");
  expect(JSON.parse(result)).toMatchObject({ warnings: [expect.stringContaining("ahead")], phases: [
    { assignments: [expect.stringContaining("session-1")], tasks: [{ id: "1.1", done: false, approval: "pending" }] },
  ] });
  expect(await run("show", "beta")).toContain("1.1 approved");
  expect(record.tip).toBe(tip);
});

test("the other specs come from main, and one that main doesn't have yet from this folder", async () => {
  const { runner, seams } = fixture();
  const needing = (phase: string) => `---\nneeds: [alpha#${phase}]\n---\n# Beta\n`, plain = "---\nstatus: active\n---\n# Beta\n";
  for (const [spec, claudeMd] of [["beta", plain], ["gamma", needing("1")]] as const) tree.write(`docs/specs/${spec}/CLAUDE.md`, claudeMd);
  const main = "c".repeat(40);
  const git = withCommits({ run: (argv, options) => argv.join(" ").endsWith("--quiet refs/remotes/origin/main^{commit}") ? { code: 0, stdout: main, stderr: "" }
    : argv.join(" ") === "git rev-parse --show-prefix" ? { code: 0, stdout: "\n", stderr: "" } : runner.run(argv, options) });
  // Main also has the spec that is asked about, older than it is here.
  for (const [path, text] of [["beta/CLAUDE.md", needing("1")], ["alpha/CLAUDE.md", needing("2")]] as const) git.write(main, `docs/specs/${path}`, text);
  const shown = JSON.parse(await planCommand(tree.root, ["show", "alpha", "--phase", "1", "--json"], joinDeps({ runner: git.runner, seams })));
  expect(shown.phases[0].incoming).toEqual(["beta CLAUDE.md needs alpha#1", "gamma CLAUDE.md needs alpha#1"]);
});

test("an unavailable joined source never offers the frozen list", async () => {
  const { run } = fixture();
  const result = await planCommand(tree.root, ["show", "alpha"], joinDeps({ seams: { recordPorts: () => undefined } }));
  expect(result).toContain("board plan for alpha is unavailable");
  expect(await run("show", "alpha")).toContain("1.1 pending");
});

test("one preview resolves the actual tasks and checks only the final graph without writing it", async () => {
  const { run, record } = fixture();
  const before = record.tip;
  const changes = [
    { setPhase: { phase: "1", fields: { needs: ["2"] } } },
    { setPhase: { phase: "2", fields: { needs: ["1"] } } },
    { setPhase: { phase: "1", fields: { needs: [] } } },
    { moveRemainingTasks: { fromPhase: "2", toPhase: "1" } },
    { addPhase: { title: "Host", tasks: ["Deploy"], edges: { work: "setup", needs: ["1"] } } },
  ];
  const preview = (edits: object[]) => run("revise", "alpha", "--file",
    tree.write("changes.json", JSON.stringify({ planVersion: 1, changes: edits })));
  const result = await preview(changes);
  expect(result).toContain("2.1 moved to phase 1");
  expect(JSON.parse(result).affected).toContainEqual(expect.objectContaining({
    spec: "alpha", phase: "2", before: expect.objectContaining({ tasks: [expect.objectContaining({ id: "2.1", text: "Hidden implementation detail" })] }),
    after: expect.objectContaining({ needs: ["1"], tasks: [] }),
  }));
  expect(await preview(changes.slice(0, 2))).toContain("cycle");
  expect(await preview([{ moveTasks: { fromPhase: "1", toPhase: "2", tasks: ["2.1"] } }])).toContain("source");
  expect(record.tip).toBe(before);
});

test("transfer keeps original gate identity and redirects a deployment wait without granting approval", async () => {
  const checkout = fixture();
  const { run, record } = checkout;
  const target = phaseDoc();
  const consumer = phaseDoc({ id: "2", needsDeployed: ["alpha#1"] });
  joinedFiles(tree, [target, consumer], "beta");
  const tip = seedRecord(record, { ...joinedDocs("beta", [target, consumer], { layout: RECORD_LAYOUT }),
    [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#1:1.1" }) });
  const changes = [
    { moveRemainingTasks: { fromPhase: "1", toSpec: "beta", toPhase: "1" } },
    { retirePhase: { phase: "1", replacedBy: "beta#1", reason: "Calendar now owns publication" } },
  ];
  const file = tree.write("transfer.json", JSON.stringify({ planVersion: 1, changes }));
  expect(await run("revise", "alpha", "--file", file)).toContain("outside");
  const result = JSON.parse(await run("revise", "alpha", "--file", file, "--also", "beta"));
  expect(result.affected).toContainEqual(expect.objectContaining({
    spec: "beta", phase: "2", after: expect.objectContaining({ needsDeployed: ["1"] }),
  }));
  expect(result.affected.find((row: { spec: string; phase: string }) => row.spec === "beta" && row.phase === "1").after.tasks)
    .toEqual([task(), { id: "1.2", origin: "alpha#1:1.1", text: "Gate: Publish", gate: true, done: false }]);
  expect(result.readiness).toContain("beta · Dead end");
  expect(result.readiness).toContain("deploy 1");
  expect(result.questions.beta).toEqual([expect.objectContaining({ about: "beta#1:1.2" })]);
  expect(record.tip).toBe(tip);
  const receipt = tree.write("preview.json", JSON.stringify({ ...result, readiness: "capacity has changed" }));
  expect(await run("revise", "alpha", "--file", receipt, "--also", "beta", "--apply")).toContain("confirmed");
  const saved = record.tip;
  expect(record.commits.get(saved!)?.parent).toBe(tip);
  expect(await phaseCommand(tree.root, ["tick", "beta", "1", "1.2"], phaseDeps({ ...checkout, env: {} }))).toContain("approval");
  expect(record.tip).toBe(saved);
  expect(await run("show", "alpha")).toContain("retired");
  const savedView = await run("show", "beta");
  expect(savedView).toContain("1.2 pending");
  expect(savedView).toContain("Dead end");
});

test("a tick racing the checked batch survives even though the plan version is unchanged", async () => {
  const { run, record } = fixture();
  const changes = [{ moveRemainingTasks: { fromPhase: "2", toPhase: "1" } }];
  const preview = await run("revise", "alpha", "--file", tree.write("change.json", JSON.stringify({ planVersion: 1, changes })));
  const rival = phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Hidden implementation detail", done: true, evidence: "rival" })] });
  record.racerBeforeNextPush = () => seedRecord(record, { "specs/alpha/phases/2.json": rival });
  expect(await run("revise", "alpha", "--file", tree.write("preview.json", preview), "--apply")).toContain("changed");
  expect(await run("show", "alpha", "--phase", "2", "--json")).toContain("rival");
  expect(await run("show", "alpha", "--phase", "1", "--json")).not.toContain("2.1");
});

test("a lost reply followed by a fresh apply confirms the one batch without repeating it", async () => {
  const { run, record } = fixture();
  const draft = { planVersion: 1, preferredOrder: [{ phases: ["2"] }, { phases: ["1"] }],
    changes: [{ changeTask: { phase: "2", action: "add", texts: ["Prepare hosting"] } }] };
  const preview = await run("revise", "alpha", "--file", tree.write("change.json", JSON.stringify(draft)));
  const apply = () => run("revise", "alpha", "--file", tree.write("preview.json", preview), "--apply");
  const push = record.push;
  record.push = (commit, lease) => {
    push(commit, lease);
    record.offline = true;
    return { kind: "offline", reason: "reply lost" };
  };
  expect(await apply()).toContain("unconfirmed");
  record.offline = false;
  const tip = record.tip;
  expect(await apply()).toContain("confirmed");
  expect(record.tip).toBe(tip);
  expect(JSON.parse(await run("show", "alpha", "--phase", "2", "--json"))).toMatchObject({
    planVersion: 2, preferredOrder: [["2"], ["1"]], phases: [{ tasks: [expect.anything(), expect.objectContaining({ text: "Prepare hosting" })] }],
  });
});

test("a late assignment blocks a reviewed edit and malformed priorities never change the plan", async () => {
  const { run, record, runner } = fixture();
  const tip = record.tip;
  const preview = (draft: object) => run("revise", "alpha", "--file", tree.write("review.json", JSON.stringify({ planVersion: 1, ...draft })));
  expect(await preview({ preferredOrder: [{ phases: ["2","2"] }] })).toContain("Duplicate");
  expect(await preview({ preferredOrder: [{ phases: ["other"] }] })).toContain("known phase");
  const reviewed = await preview({ changes: [{ setPhase: { phase: "2", fields: { title: "Collect" } } }] });
  holdInHub(gitAt(tree.root, runner), claim({ phase: "2" }));
  expect(await run("revise", "alpha", "--file", tree.write("save.json", reviewed), "--apply")).toContain("assigned");
  expect(record.tip).toBe(tip);
});

test("show has other machines' claims from the last round, and a change asks origin again before it is saved", async () => {
  using home = hubFolder();
  const before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  try {
    const { run, record, commonDir, onOrigin } = fixture();
    const elsewhere = fakeOrigin(), hub = home.open();
    const project = valueOf(bookkeeping.rememberClone(hub, { commonDir, mainDir: tree.root, origin: STUB_ORIGIN }));
    const lease = valueOf(bookkeeping.takeLease(hub, "sync", "me", 1, 1_000))!;
    storeTaken(hub, project, { ...elsewhere.take("taras", "alpha", "1")!, sha: "a".repeat(40) }, 0, true);
    bookkeeping.markRead(hub, project, { claims: 1 }, lease);
    expect(await run("show", "alpha")).toMatch(/^1 .* at taras@taras-mac/m);
    expect(onOrigin.asked).toBe(0);

    const reviewed = await run("revise", "alpha", "--file", tree.write("review.json", JSON.stringify({ planVersion: 1, changes: [{ setPhase: { phase: "2", fields: { title: "Collect" } } }] })));
    const taken = `tree 1\n\n${elsewhere.take("taras", "alpha", "2")!.body}`, sha = "b".repeat(40);
    Object.assign(onOrigin, { listed: `${sha}\trefs/spec-claims/alpha/2\n`, commits: `${sha} commit ${Buffer.byteLength(taken)}\n${taken}\n` });
    const tip = record.tip;
    expect(await run("revise", "alpha", "--file", tree.write("save.json", reviewed), "--apply")).toContain("assigned");
    expect(record.tip).toBe(tip);
  } finally { process.env.SPEC_HUB = before; }
});

test("a frozen layout and unanswered questions cannot be bypassed through a batch", async () => {
  const { run, phases, record } = fixture();
  const tip = seedRecord(record, { ...joinedDocs("alpha", phases.map(p => ({ ...p, pr: "A" })), {
    layout: RECORD_LAYOUT, specBranch: { cutFrom: "main", shipAlone: [] } }),
    [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#1:1.1" }),
    [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#2" }) });
  const preview = (changes: object[]) => run("revise", "alpha", "--file", tree.write("changes.json", JSON.stringify({ planVersion: 1, changes })));
  expect(await preview([{ setPhase: { phase: "1", fields: { pr: "B" } } }])).toContain("frozen");
  expect(await preview([{ moveRemainingTasks: { fromPhase: "1", toPhase: "2" } }])).toContain("Conflicting open");
  expect(await preview([{ changeTask: { phase: "1", action: "drop", task: "1.1" } }])).toContain("protected approval");
  expect(record.tip).toBe(tip);
});

test("cross-spec consumers outside scope hold a retirement and an empty transfer cannot be released", async () => {
  const { run, record } = fixture();
  const external = phaseDoc({ needs: ["alpha#2"] });
  joinedFiles(tree, [external], "other");
  const tip = seedRecord(record, joinedDocs("other", [external], { layout: RECORD_LAYOUT }));
  const preview = (changes: object[]) => run("revise", "alpha", "--file", tree.write("revision.json", JSON.stringify({ planVersion: 1, changes })));
  const retire = { retirePhase: { phase: "2", replacedBy: "1", reason: "Combined" } };
  expect(await preview([retire])).toContain("remaining work");
  expect(await preview([{ moveRemainingTasks: { fromPhase: "2", toPhase: "1" } }, retire])).toContain("other Phase 1");
  expect(await preview([{ changeTask: { phase: "2", task: "2.1", action: "drop" } }, retire])).toContain("disposition");
  expect(record.tip).toBe(tip);
  seedRecord(record, joinedDocs("other", [phaseDoc({ needs: ["alpha"] })], { layout: RECORD_LAYOUT }));
  const move = { moveRemainingTasks: { fromPhase: "2", toSpec: "beta", toPhase: "1" } };
  joinedFiles(tree, [phaseDoc()], "beta");
  seedRecord(record, joinedDocs("beta", [phaseDoc()], { layout: RECORD_LAYOUT }));
  const path = tree.write("revision.json", JSON.stringify({ planVersion: 1, changes: [
    move, { retirePhase: { ...retire.retirePhase, replacedBy: "beta#1" } },
  ] }));
  expect(await run("revise", "alpha", "--file", path, "--also", "beta")).toContain("other Phase 1");
});
