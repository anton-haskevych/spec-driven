import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { joinCommand } from "../commands/join";
import { ownerCommand } from "../commands/owner";
import { phaseCommand } from "../commands/phase";
import { publishDocsReport } from "../commands/publish-docs";
import { shipCommand } from "../commands/ship";
import { gitAt } from "../core/git";
import { landFocus } from "../focus/land";
import { BASE_LAYOUT } from "../mainline/base-cache";
import { bannerLine } from "../plan/banner";
import { SETTINGS_FILE } from "../playbook/settings";
import { fakeCheckout, fieldWriteDeps, joinDeps, phaseDeps } from "./command-deps";
import { commitLog, docOf } from "./fake-record";
import { specFiles, SPEC, type PhaseSpec } from "./join-fixtures";
import { fetchMain } from "./pin-default";
import { routeGh, strictRunner, stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("landing-"); });
afterEach(() => tree.cleanup());

const tip = "a".repeat(40);
const meta = "---\nstatus: active\n---\n# Spec\n";
const dir = `docs/specs/${SPEC}`;
const main = (path: string) => `.git/spec-board/base/${tip}.${BASE_LAYOUT}/${path}`;
const phases: PhaseSpec[] = [
  { id: "1", done: true, tasks: [["One", true]] },
  { id: "2", tasks: ["Alpha", "Beta"] },
];

function published(files: readonly PhaseSpec[] = phases) {
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: [
    ...fetchMain(tip),
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], {}],
    [["git", "--no-optional-locks", "for-each-ref", `--format=%(refname:short) %(ahead-behind:${tip})`, "refs/heads"], {}],
  ] });
  tree.write(SETTINGS_FILE, "---\ndocs: branch\n---\n");
  tree.write(main(SETTINGS_FILE), "---\ndocs: main\nboard: { record: on }\n---\n");
  tree.write(main(dir + "/CLAUDE.md"), meta);
  for (const [name, body] of specFiles(files)) {
    const text = name === "progress.md" ? bannerLine("2026-11-11") + "\n" + body : body;
    tree.write(main(dir + "/" + name), text);
  }
  return checkout;
}

describe("join uses the published plan", () => {
  const now = () => new Date("2026-11-11T12:00:00Z");
  test("a spec with more phases than one edit takes still joins whole", async () => {
    const checkout = published(Array.from({ length: 60 }, (_, index) => ({ id: String(index + 1), edges: "needs: []", tasks: ["Task"] })));
    const output = await joinCommand(tree.root, [SPEC], joinDeps({ ...checkout, now }));
    expect(output).toBe(`join: ${SPEC} is on the board (60 phases, 60 tasks, 0 worktrees read)`);
    expect(docOf(checkout.record, `specs/${SPEC}/phases/60.json`)).toMatchObject({ tasks: [{ id: "60.1", text: "Task" }] });
    expect(commitLog(checkout.record)).toEqual([`record: join ${SPEC}`]);
  });

  test("the spec's fields and its merged PR come over from main's files", async () => {
    const checkout = published();
    tree.write(main(`${dir}/CLAUDE.md`), "---\nstatus: active\nowner: Taras\nfocus: must\nship: auto\npriority: p1\ndue: 2026-12-01\n---\n# Spec\n");
    tree.write(main(`${dir}/pr-opening.md`), "# PR\n\n## Spec state\n\nPR #37 merged 2026-11-10 as 9392c3f (squash).\n");
    tree.write(dir + "/CLAUDE.md", "---\nowner: Other\n---\n");
    const unavailable = stubRunner([[["gh", "pr", "view", "37"], { code: 1 }]]);
    const runner = routeGh(unavailable, checkout.runner);
    expect(await joinCommand(tree.root, [SPEC], joinDeps({ runner, seams: checkout.seams, now }))).toContain("is on the board");
    expect(docOf(checkout.record, `specs/${SPEC}/spec.json`)).toMatchObject({ layout: 4, status: "active", owner: "Taras", focus: "must", ship: "auto" });
    expect(docOf(checkout.record, `specs/${SPEC}/prs/default.json`)).toEqual({ group: "default", branch: `feat/${SPEC}`, state: "merged", number: 37, mergedAt: "2026-11-10", mergedSha: "9392c3f", method: "squash" });
    expect(docOf(checkout.record, "cards/0/c1.json")).toMatchObject({ title: "Spec", commitment: "asked", priority: "p1", due: "2026-12-01", coveredBy: [SPEC] });
    expect(docOf(checkout.record, "sources/c1/a.json")).toMatchObject({ role: "origin", app: "spec", quote: "Spec", ref: `spec:${SPEC}` });
  });

  test("a phase's in-flight note comes over as its hand-off note, and its parks as questions", async () => {
    const checkout = published();
    tree.write(main(`${dir}/in-flight/phase-2.md`), "# In-flight — phase 2\n\nPick up at Beta.\n\n## Needs you\n- Parked 2026-11-10T09:00:00Z: Ship Beta today? · recommend: yes\n");
    expect(await joinCommand(tree.root, [SPEC], joinDeps({ ...checkout, now }))).toContain("is on the board");
    expect(docOf(checkout.record, `specs/${SPEC}/phases/2.json`)).toMatchObject({ handoff: { at: "2026-11-11T12:00:00+00:00", by: "unknown", note: "# In-flight — phase 2\n\nPick up at Beta.\n" } });
    expect(docOf(checkout.record, `specs/${SPEC}/questions/q1.json`)).toEqual({ id: "q1", about: `${SPEC}#2`, kind: "question", askedAt: "2026-11-10T09:00:00Z", askedBy: "unknown", question: "Ship Beta today?", recommend: "yes" });
  });

  test("a spec that is not on the board is refused", async () => {
    const checkout = published();
    const outcome = await joinCommand(tree.root, [SPEC, "--tidy"], joinDeps({ ...checkout, now }));
    expect(outcome).toBe(`join: refused, nothing written. ${SPEC} is not on the board; only a joined spec is tidied.`);
    expect(checkout.record.tip).toBeUndefined();
  });
});

test("refuses a spec that exists only on a branch", async () => {
  const { runner, seams, record } = published();
  const file = tree.write("docs/specs/b/CLAUDE.md", meta);
  const deps = fieldWriteDeps({ runner, seams });
  const reason = "no spec named b on origin/main; land the spec first";
  expect(await ownerCommand(tree.root, ["b", "taras"], runner, deps)).toBe("owner: " + reason);
  expect(await shipCommand(tree.root, ["b", "auto"], runner, deps)).toBe("ship: " + reason);
  expect(await landFocus(gitAt(tree.root, runner), { defaultBranch: "main", action: { kind: "add", spec: "b", band: "should" } }))
    .toEqual({ kind: "refused", reason });
  expect(readFileSync(file, "utf8")).toBe(meta);
  expect(record.tip).toBeUndefined();
});

test("a phase ticked only in the checkout cannot be marked deployed on main", async () => {
  const checkout = published();
  const local = tree.write(dir + "/progress.md", "- [x] Phase 2 — P2 → phases/phase-2.md\n");
  expect(await phaseCommand(tree.root, ["deployed", SPEC, "2", "--land"], undefined, phaseDeps(checkout)))
    .toBe("phase deployed: Phase 2 is not ticked; only a finished phase can be deployed");
  expect(readFileSync(local, "utf8")).toStartWith("- [x] Phase 2");
});

test("me with no configured git name writes nothing", async () => {
  const runner = strictRunner([[["git", "-c", "user.useConfigOnly=true", "-c", "user.email=spec-driven@invalid", "var", "GIT_AUTHOR_IDENT"], { code: 1 }]]);
  expect(await ownerCommand(tree.root, ["a", "me"], runner)).toBe("owner: can't tell who you are; set git user.name, or name the person");
});

test("phase deployed with a missing phase keeps its usage", async () => {
  expect(await phaseCommand(tree.root, ["deployed", "billing"], undefined, phaseDeps())).toBe("usage: phase deployed <spec> <phase> [--date YYYY-MM-DD] [--land]");
});

test("branch docs stay on the feature PR even if main uses another policy", () => {
  const { runner } = published();
  expect(publishDocsReport(tree.root, [], runner)).toBe("publish-docs: docs: branch — spec docs ride the feature PR; use spec.ts push");
  expect(runner.calls).toEqual([]);
});
