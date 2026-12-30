import { table } from "./parity-table";
import { renderBrief } from "../crew/brief";
import { launchRequest } from "../launch/request";
import { linkedProcedure } from "./instructions";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { revise } from "../plan/revision/transfer";
import { phaseDoc, specDoc, task } from "./record-factories";
import type { JoinedPlan } from "../plan/state-source";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");

// The guide's §7 with everything it sends a reader to.
function oneSpec() {
  const section = read("oversee-crew.md").split(/^## 7\. One spec$/m)[1]!.split(/^## /m)[0]!;
  const files = [...section.matchAll(/\]\((references\/crew\/[\w-]+\.md)\)/g)].map(([, file]) => file!);
  expect(files).toEqual(["one-spec", "one-spec-start", "dead-ends", "one-spec-release"].map(name => `references/crew/${name}.md`));
  return files.map(read).join("\n");
}

test("one-spec crew instructions use scoped commands and retain the default review hold", () => {
  const guide = read("oversee-crew.md");
  const text = oneSpec();
  expect(guide + text).not.toContain("defaultEnvironmentId");
  expect(text).toMatch(/crew launch babysit <spec> default .*named ship mode/i);
  expect(text).toMatch(/ship-alone group.*this section's ship mode/);
  for (const command of [
    "crew overseer --spec <spec>", "ready <spec> --order",
    "crew start --spec <spec> [--ship-alone <group,…>]", "crew tick --spec <spec>",
  ]) expect(text).toContain(`\`${command}\``);
  expect(text).toMatch(/`PR moment: <spec> final PR`.*`crew launch babysit <spec> default`/);
  expect(text).toContain("`Finished: <spec>");
  expect(text).toMatch(/`ship:`.*`pr.ship`.*`hold-for-review`/);
  expect(text).toContain("crew wait --spec <spec> --timeout 20s");
  expect(text).toContain("crew continue --spec <spec>");
});

test("the documented startup repair moves only the production check and retains completed work", () => {
  const example = read("references/crew/dead-ends.md").split("```json")[1]!.split("```")[0]!;
  const { changes }: { changes: unknown[] } = JSON.parse(example);
  const completed = task({ id: "3.1", done: true, evidence: "shipped work" });
  const plan: JoinedPlan = { spec: specDoc({ phases: ["3", "4"], planVersion: 7 }), phases: [
    phaseDoc({ id: "3", tasks: [completed, task({ id: "3.2" })] }), phaseDoc({ id: "4", needs: ["3"] }),
  ] };
  const after = revise(new Map([["checkout", plan]]), "checkout", changes).get("checkout")!;
  expect(after.phases).toMatchObject([{ id: "3", tasks: [completed] },
    { id: "3a", work: "check", needsDeployed: ["3"], tasks: [{ id: "3.2" }] }, { id: "4", needs: ["3a"] }]);
  expect(after.phases[2]?.why?.["3a"]).toBeTruthy();
});

test("the briefing separates a new board run from succession and continuing ownership", () => {
  const guide = read("oversee-crew.md");
  const start = guide.split("## 1. Start")[1]?.split("## 2.")[0] ?? "";
  expect(start).toMatch(/briefing.*continuing.*§3/is);
  const successor = linkedProcedure(start, /Existing crew/);
  expect(successor).toMatch(/came too late.*start nothing.*stop/);
  expect(successor).toMatch(/--replace <overseer>.*only when the user/);
  expect(successor).toMatch(/tick --no-launch.*when the crew runs.*paused crew/);
  expect(linkedProcedure(start, /New board crew/)).toContain("crew board --for me --json");
});

test("lane workers merge before execution and finish after merging again", () => {
  expect(read("references/start-phase.md")).toMatch(/lane.*before any work.*merge-back\.md/);
  const lane = read("references/merge-back.md");
  expect(lane).toContain("tools/spec.ts merge-back <spec>`");
  expect(lane).toContain("merge-back <spec> --push");
  const handoff = read("handoff.md");
  expect(handoff.indexOf("tools/spec.ts finish <spec-name>`")).toBeGreaterThan(handoff.indexOf("tools/spec.ts merge-back <spec-name>`"));
  expect(read("babysit.md")).toContain("pre-PR checks");
});

test("a completed lane reaches only merge-back and handoff through both worker routes", () => {
  const brief = renderBrief({ overseer: "own", spec: "shop", target: { phase: "3" }, tree: "/work", specBranch: "feat/shop", mergeBack: true, notes: [], instructions: [] });
  expect(brief).toContain("Only the merge back is left");
  expect(brief).toContain("execute.md → Crew worker");
  expect(read("handoff.md")).toContain("(execute.md#crew-worker)");
  const worker = linkedProcedure(read("execute.md"), /^## Crew worker$/m);
  expect(worker).toMatch(/Only the merge back is left.*merge-back\.md#only-the-merge-back-is-left/);
  expect(read("references/merge-back.md")).toMatch(/open task.*claim nothing.*claim take.*Bring the others.*Hand off/s);
  expect(worker).toMatch(/no .*pr open.*no babysitter launch/);
});

test("both PR callers use the displayed order and send only the chosen launch", () => {
  const gate = linkedProcedure(read("execute.md"), /^## 10\. /m);
  expect(linkedProcedure(read("handoff.md"), /A PR group is ready/)).toBe(gate);
  expect(gate).toMatch(/context status <spec>.*Standing ship mode/s);
  expect(gate).toMatch(/auto.*Babysit it.*hold-for-review.*Hold for review/);
  const actions = new Map([...gate.matchAll(/^- \*\*(.+?)\*\* (.+)$/gm)].map(([, name, action]) => [name, action!]));
  for (const [setting, first, second] of [["PRs ready", "Babysit it", "Draft"], ["PRs draft", "Draft", "Babysit it"]] as const) {
    const row = table(gate, "Ask and interpret the reply").find(([mode]) => mode === setting);
    expect(row?.slice(1)).toEqual([first, second, "Merge now", "Hold for review"]);
    for (const name of row!.slice(1)) {
      const command = actions.get(name) ?? "";
      if (name === "Merge now") expect(command).toContain("pr merge <n> --now");
      else if (name === "Draft") {
        expect(command).toContain("pr open <spec> <group> --draft");
        expect(command).not.toContain("launch babysit");
      } else {
        const args = /spec\.ts launch ([^`]+)/.exec(command)?.[1]?.replace("<spec>", "shop").replace("<group>", "D");
        expect(launchRequest(args?.split(" ") ?? [])).toMatchObject({ ok: true, value: { spec: "shop", target: "D", subCommand: "babysit", hold: name === "Hold for review" } });
      }
    }
  }
  const mode = read("babysit.md").split("## Assignment and mode")[1]?.split("### Verified")[0];
  expect(mode).toMatch(/explicit .*hold.*always wins.*approved.*Standing ship mode.*final PR.*hold-for-review/is);
});
