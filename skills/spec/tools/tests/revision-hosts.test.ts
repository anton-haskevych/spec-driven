import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runCodexCommand } from "../codex";
import { runClaudeCommand } from "../spec";
import { crewDepsOn } from "./crew-fake-deps";
import { createTree } from "./tree";
import { docOf, recordPhaseOf, seedRecord } from "./fake-record";
import { phaseDoc, task } from "./record-factories";
import { takeOnRemote } from "../claims/take-claim";
import { hubFolder } from "./hub-fixture";
import { claim } from "./factories";
import { revisionFixture } from "./revision-fixture";

const id = "c0ffee12-0f75-4623-beeb-95b1e6509824";
const actors = [{ CLAUDE_CODE_SESSION_ID: id }, { CODEX_THREAD_ID: id }];

for (const env of actors) test.each(["independent", "lost reply", "conflict"])((env.CODEX_THREAD_ID ? "Codex" : "Claude") + " linked review with %s", async outcome => {
  const tree = createTree();
  try {
    const fixture = revisionFixture(tree);
    const { runner, seams, record, phases } = fixture;
    const type = (args: string[]) => {
      const deps = { ...crewDepsOn(runner, { env }), seams };
      return env.CODEX_THREAD_ID ? runCodexCommand(["spec-review", "alpha", "--", ...args], tree.root, deps) : runClaudeCommand(args, tree.root, deps);
    };
    const reports = Array.from({ length: 8 }, (_, i) => ["report " + i, tree.write("docs/specs/alpha/reviews/" + i + ".md", "report " + i)] as const);
    const deadline = (days: number) => ({ ...phases[1], tasks: [task({ id: "2.1", text: "Cancel within " + days + " days" })] });
    const path = "specs/alpha/phases/2.json";
    seedRecord(record, { [path]: deadline(5) });
    const draft = tree.write("change.json", JSON.stringify({ planVersion: 1, changes: [
      { changeTask: { action: "edit", phase: "2", task: "2.1", ifText: "Cancel within 5 days", text: "Cancel within 7 days" } },
      { changeTask: { action: "add", phase: "2", texts: ["Notify everyone"] } },
    ] }));
    const command = ["plan", "revise", "alpha", "--file"];
    let pushes = 0;
    const work = () => ({ boardReads: record.fetches, claimListings: fixture.onOrigin.asked, pushes });
    const push = record.push;
    record.push = (...args) => { pushes++; return push(...args); };
    const preview = await type([...command, draft]);
    expect(work()).toEqual({ boardReads: 0, claimListings: 0, pushes: 0 });
    expect(preview).toContain("Cancel within 7 days");
    const review = tree.write("preview.json", preview);
    const independent = phaseDoc({ tasks: [task({ done: true, evidence: "complete" })] });
    const tip = seedRecord(record, outcome === "conflict" ? { [path]: deadline(3) } : { "specs/alpha/phases/1.json": independent });
    if (outcome === "lost reply") record.nextPush = "lost";
    const apply = () => type([...command, review, "--apply"]);
    const answer = await apply();
    if (outcome === "conflict") {
      expect(work()).toEqual({ boardReads: 1, claimListings: 0, pushes: 0 });
      expect(record.tip).toBe(tip);
      expect(answer).toContain("Cancel within 3 days");
      expect(answer).toContain("Cancel within 7 days");
    } else {
      expect(answer).toMatch(/^plan: revision confirmed/);
      expect(work()).toEqual({ boardReads: outcome === "lost reply" ? 2 : 1, claimListings: 0, pushes: 1 });
      if (outcome === "lost reply") await replayAfterClaim(fixture, apply);
      expect(work().pushes).toBe(1);
      expect(recordPhaseOf(record, "alpha", "1")).toEqual(independent);
      expect(recordPhaseOf(record, "alpha", "2")).toMatchObject({ tasks: [{ text: "Cancel within 7 days" }, { text: "Notify everyone" }] });
    }
    for (const [text, file] of reports) expect(readFileSync(file, "utf8")).toBe(text);
  } finally { tree.cleanup(); }
});

async function replayAfterClaim({ record, claims }: ReturnType<typeof revisionFixture>, apply: () => Promise<string>) {
  using home = hubFolder();
  const accepted = record.tip;
  const taken = takeOnRemote({ hub: home.open(), project: "other", remote: claims, pid: process.pid, now: Date.now },
    { holder: { host: "peer", user: "worker" }, claim: claim({ spec: "alpha", phase: "2", sessionId: "peer" }) });
  expect(taken.kind).toBe("taken");
  const path = "specs/alpha/spec.json";
  const later = seedRecord(record, { [path]: { ...docOf(record, path) as object, lastRevision: "a".repeat(64) } });
  expect(await apply()).toBe("plan: revision confirmed at " + accepted);
  expect(record.tip).toBe(later);
  expect([...claims.refs.values()].map(c => c.claim.sessionId)).toEqual(["peer"]);
}
