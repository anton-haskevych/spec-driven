import { describe, expect, test } from "bun:test";
import { newSpecPlan } from "../plan/new-spec";
import { withKnownWaits } from "../plan/saved-new-plan";
import { prDocPath } from "../plan/kinds";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { planCommand } from "../commands/plan";
import { fakeCheckout, joinDeps } from "./command-deps";
import { withCommits } from "./committed-tree";
import { fetchMain } from "./pin-default";
import { createTree } from "./tree";
import { specFiles } from "./join-fixtures";
import { docOf, viewOf } from "./fake-record";
import { joinedDocs, cardDoc, phaseDoc, prDoc, specDoc } from "./record-factories";

describe("newSpecPlan", () => {
  test("an unsafe origin stops a new open plan, while terminal work needs no card", () => {
    const plan = (status: string) => newSpecPlan({ spec: specDoc({ status }), phases: [], card: { title: "Test", createdAt: "bad date" } }, "join")(viewOf({}));
    expect(plan("draft")).toMatchObject({ refused: expect.stringContaining("checkout") });
    expect(plan("done")).toMatchObject({ ops: [{ path: "specs/checkout/spec.json" }] });
  });

  test("a joining spec gets one not-opened PR document per code group, in the same batch", () => {
    const phases = [phaseDoc({ id: "1", pr: "A" }), phaseDoc({ id: "2", pr: "B" }), phaseDoc({ id: "3", pr: "B" }), phaseDoc({ id: "4", code: false, tasks: [] })];
    const planned = newSpecPlan({ spec: specDoc({ phases: ["1", "2", "3", "4"] }), phases }, "join")(viewOf({}));
    if (!("ops" in planned)) throw new Error("expected ops");
    expect(planned.ops.filter((op) => op.path.includes("/prs/"))).toEqual([
      { op: "create", path: prDocPath("checkout", "A"), doc: prDoc({ group: "A" }) },
      { op: "create", path: prDocPath("checkout", "B"), doc: prDoc({ group: "B" }) },
    ]);
  });

  test("the spec's card lands in the same batch, unless a card already covers it", () => {
    const phases = [phaseDoc({ id: "1", pr: "A" })];
    const card = { title: "Checkout", priority: "p2" as const };
    const planned = newSpecPlan({ spec: specDoc({ phases: ["1"] }), phases, card }, "join")(viewOf({}));
    if (!("ops" in planned)) throw new Error("expected ops");
    expect(planned.ops.slice(-2).map((op) => op.path)).toEqual(["cards/0/c1.json", "sources/c1/a.json"]);
    const covered = newSpecPlan({ spec: specDoc({ phases: ["1"] }), phases, card }, "join")(viewOf({ "cards/0/c1.json": cardDoc({ id: "c1", coveredBy: ["checkout"] }) }));
    if (!("ops" in covered)) throw new Error("expected ops");
    expect(covered.ops.some((op) => op.path.startsWith("cards/"))).toBe(false);
  });
});

test("whoever saves a new plan hears of waits that lead nowhere, and a join lands with them", () => {
  const draft = { spec: specDoc(), phases: [phaseDoc({ needsDeployed: ["other#1-2"] })] };
  const plan = withKnownWaits(newSpecPlan(draft, "plan"), { spec: "checkout", phases: draft.phases });
  expect(plan(viewOf({}))).toMatchObject({ refused: expect.stringContaining("unresolved") });
  const external = viewOf(joinedDocs("other", [phaseDoc(), phaseDoc({ id: "2", code: false, work: "setup" })]));
  expect(plan(external)).toMatchObject({ refused: expect.stringContaining("other#1-2 (setup)") });
  expect(newSpecPlan(draft, "join")(external)).toHaveProperty("ops");
});

test("plan apply checks file waits and the card origin before publishing either", async () => {
  const tree = createTree();
  try {
    tree.spec("input", Object.fromEntries(specFiles([{ id: "1", edges: "work: setup", tasks: ["Collect sample"] }])));
    const file = "phases/phase-1.md";
    const beta = tree.spec("beta", { [file]: "# Design", "product-brief.md": "> Match the sample" });
    const head = "a".repeat(40);
    const { runner, seams, record } = fakeCheckout({ head, commonDir: join(tree.root, ".git"), answers: [
      ...fetchMain(head), [["git", "rev-parse", "--show-prefix"], {}],
      [["git", "diff", "--quiet", head + "..." + head, "--", beta.dir], {}],
    ] });
    const git = withCommits(runner);
    git.write(head, "docs/specs/input/CLAUDE.md", "# Input");
    const deps = joinDeps({ runner: git.runner, seams });
    const apply = (why?: Record<string, string>, tasks = ["Gate: Approve design"]) => {
      const phase = { id: "1", file, title: "Design", work: "design", gate: "design", needs: ["input#1"], why, tasks };
      const draft = tree.write("draft.json", JSON.stringify({ phases: [phase] }));
      return planCommand(tree.root, ["apply", "beta", "--file", draft], deps);
    };
    const progress = join(beta.dir, "progress.md");
    expect(await apply()).toContain("say what the design takes");
    expect(record.tip).toBeUndefined();
    expect(existsSync(progress)).toBeFalse();
    const why = { "input#1": "Sample headers" };
    tree.write("docs/specs/beta/CLAUDE.md", "---\ncreated: invalid\n---\n# Design");
    expect(await apply(why)).toContain("Cannot make a valid card and origin");
    expect(record.tip).toBeUndefined();
    expect(existsSync(progress)).toBeFalse();
    const asking = (line: string) => tree.write("docs/specs/beta/CLAUDE.md", `# Design\n## Requested deliverables\n${line}\n`);
    asking("- D1 Compare both importers");
    expect(await apply(why)).toContain("- D1 Compare both importers");
    asking("- [D1] Compare both importers");
    expect(await apply(why, ["Look at speed", "Gate: Approve design [D1]"])).toContain("Compare both importers");
    expect(record.tip).toBeUndefined();
    expect(existsSync(progress)).toBeFalse();
    expect(await apply(why, ["Gate: Approve design", "Compare both importers and say which one to keep [D1]"])).toContain("beta is on the board");
    expect(existsSync(progress)).toBeTrue();
    expect(docOf(record, "specs/beta/phases/1.json")).toMatchObject({ work: "design", why, gate: "design", tasks: [{ id: "1.1", gate: true, done: false }, { id: "1.2" }] });
    expect(docOf(record, "cards/0/c1.json")).toMatchObject({ title: "Design", coveredBy: ["beta"] });
    expect(docOf(record, "sources/c1/a.json")).toMatchObject({ card: "c1", quote: "Match the sample" });
  } finally { tree.cleanup(); }
});
