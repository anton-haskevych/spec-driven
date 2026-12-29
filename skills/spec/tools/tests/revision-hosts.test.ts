import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runCodexCommand } from "../codex";
import { runForSession } from "../dispatch";
import { crewDepsOn } from "./crew-fake-deps";
import { createTree } from "./tree";
import { recordPhaseOf, seedRecord } from "./fake-record";
import { phaseDoc, task } from "./record-factories";
import { revisionFixture } from "./revision-fixture";

const id = "c0ffee12-0f75-4623-beeb-95b1e6509824";
const actors = [{ CLAUDE_CODE_SESSION_ID: id }, { CODEX_THREAD_ID: id }];

for (const env of actors) test.each([false, true])((env.CODEX_THREAD_ID ? "Codex" : "Claude") + " linked review, conflicting deadline %s", async conflict => {
  const tree = createTree();
  try {
    const { runner, seams, record, phases } = revisionFixture(tree);
    const deps = { ...crewDepsOn(runner, { env }), seams };
    const type = (args: string[]) => env.CODEX_THREAD_ID ? runCodexCommand(args, tree.root, deps) : runForSession(args, tree.root, deps);
    const reports = Array.from({ length: 8 }, (_, i) => ["report " + i, tree.write("docs/specs/alpha/reviews/" + i + ".md", "report " + i)] as const);
    const deadline = (days: number) => ({ ...phases[1], tasks: [task({ id: "2.1", text: "Cancel within " + days + " days" })] });
    const path = "specs/alpha/phases/2.json";
    seedRecord(record, { [path]: deadline(5) });
    const draft = tree.write("change.json", JSON.stringify({ planVersion: 1, changes: [
      { changeTask: { action: "edit", phase: "2", task: "2.1", ifText: "Cancel within 5 days", text: "Cancel within 7 days" } },
      { changeTask: { action: "add", phase: "2", texts: ["Notify everyone"] } },
    ] }));
    const command = ["plan", "revise", "alpha", "--file"];
    const preview = await type([...command, draft]);
    expect(preview).toContain("Cancel within 7 days");
    const review = tree.write("preview.json", preview);
    const independent = phaseDoc({ tasks: [task({ done: true, evidence: "complete" })] });
    const tip = seedRecord(record, conflict ? { [path]: deadline(3) } : { "specs/alpha/phases/1.json": independent });
    const answer = await type([...command, review, "--apply"]);
    if (conflict) {
      expect(record.tip).toBe(tip);
      expect(answer).toContain("Cancel within 3 days");
      expect(answer).toContain("Cancel within 7 days");
    } else {
      expect(answer).toMatch(/^plan: revision confirmed/);
      expect(recordPhaseOf(record, "alpha", "1")).toEqual(independent);
      expect(recordPhaseOf(record, "alpha", "2")).toMatchObject({ tasks: [{ text: "Cancel within 7 days" }, { text: "Notify everyone" }] });
    }
    for (const [text, file] of reports) expect(readFileSync(file, "utf8")).toBe(text);
  } finally { tree.cleanup(); }
});
