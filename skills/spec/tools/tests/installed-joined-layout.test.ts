import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runJoinedCycle } from "../runtime/codex/joined-cycle";
import { handoffFixture } from "./claude-handoff-authority-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { createTree } from "./tree";

test.each(["publish", "reconcile"] as const)("the paired joined %s adapters require docs on main and registration", async action => {
  const tree = createTree("mixed-layout-");
  try {
    const fixture = await handoffFixture(tree, "joined", "branch");
    const scope = fixture.joined(action);
    fixture.turns.user(scope.request.trim());
    expect((await fixture.preview(scope)).ok).toBeFalse();
    const { receipt, generation, note, board, confirmation } = scope;
    expect(receipt.registration).toEqual({ kind: "skipped", reason: "branch" });
    const { spec, phase, branch, defaultBranch, head, cwd, originKey, holder } = confirmation;
    const own = { id: "receiver", source: LOCAL_CODEX };
    const local = claimDocument({ ref: own, workspace: cwd, spec, phase, branch });
    const expected = { originKey, local, remote: { holder, document: structuredClone(local), sha: "2".repeat(40) } };
    const request = { action, shared: true, cwd, expectedOwn: own, revision: board.revision, generation, note,
      executionPath: "/codex/skills/spec/SKILL.md", phaseVersion: board.operation.phaseVersion, expected } as const;
    const target = { spec, phase, branch, defaultBranch, head, docs: "branch" } as const;
    let invoked = false;
    const trap = async (): Promise<never> => { invoked = true; throw Error("unexpected writer operation"); };
    const port = { read: trap, authorize: trap, authorizeNote: trap };
    const registered = { ...receipt, registration: { kind: "registered", sha: scope.history.board } } as const;
    for (const input of [
      { ...request, target, receipt },
      { ...request, target, receipt: registered },
      { ...request, target: { ...target, docs: "main" } as const, receipt },
    ]) expect((await runJoinedCycle(input, port)).ok).toBeFalse();
    expect(invoked).toBeFalse();
  } finally { tree.cleanup(); }
});
