import { expect, test } from "bun:test";
import { phaseCommand } from "../commands/phase";
import { sessionPlanMemory } from "../plan/plan-version";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { createTree } from "./tree";

test("a plan change by a peer appears once, even when the next command refuses", async () => {
  const tree = createTree();
  try {
    const checkout = joinedCheckout(tree);
    const session = (id: string) => {
      const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: id },
        memory: sessionPlanMemory(id, tree.root), now: () => new Date("2026-11-12T10:00:00Z") });
      return (...args: string[]) => phaseCommand(tree.root, args, undefined, deps);
    };
    const a = session("sa");
    const b = session("sb");

    expect(await a("set", "alpha", "3", "--title", "Renamed")).toStartWith("set: phase 3");
    expect(await b("add", "alpha", "Polish", "--needs", "3")).toStartWith("add: phase 4 — Polish");

    const heard = await a("deployed", "alpha", "2", "--date", "2026-11-12");
    expect(heard.split("\n")[0]).toBe("Plan changed since this session loaded it (v2 → v3): phase 4 added");
    expect(heard.split("\n").at(-1)).toBe("phase deployed: Phase 2 is not ticked; only a finished phase can be deployed");

    expect(await a("park", "alpha", "3", "Ship today?")).toStartWith("question: q1 open on phase 3");
    expect(await b("park", "alpha", "4", "Copy ok?")).toStartWith("question: q2 open on phase 4");
  } finally { tree.cleanup(); }
});
