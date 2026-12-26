import { prDocPath } from "../plan/kinds";
import { expect, test } from "bun:test";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { crewInHub } from "./crew-in-hub";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";

test("a successful crew tick names open setup and a question after delivery", async () => {
  const f = await crewInHub();
  try {
    const docs: Record<string, unknown> = joinedDocs("alpha", [
      phaseDoc({ title: "Export", tasks: [task({ done: true })] }),
      phaseDoc({ id: "2", work: "setup", code: false, title: "Turn it on" }),
      phaseDoc({ id: "3", work: "ask", code: false, title: "Tell Jane" }),
    ], { layout: 4 });
    docs[prDocPath("alpha", "default")] = prDoc({ group: "default", branch: "feat/alpha", number: 7, state: "merged" });
    const view = viewOf(docs), plans = planSourceOf({ kind: "read", live: true, view });
    Object.assign(f.extra, { plans, ready: [], states: new Map([["alpha", plans.state({ name: "alpha", dir: f.root })]]) });
    const { run } = f.deps.runner;
    f.deps.runner.run = (argv, options) => argv.includes(RECORD_REF) ? { stdout: `${view.tip.kind === "at" && view.tip.sha}\t${RECORD_REF}`, stderr: "", code: 0 } : run(argv, options);
    const report = await f.tick();
    expect(f.runs()[0]?.state, report).toBe("finished");
    expect(report).toContain("awaiting release 1 — Export");
    expect(report).toContain("setup 2 — Turn it on");
    expect(report).toContain("ask 3 — Tell Jane");
  } finally { f.cleanup(); }
});
