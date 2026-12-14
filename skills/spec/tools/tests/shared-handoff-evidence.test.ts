import { expect, test } from "bun:test";
import { runSharedHandoff, withSharedHandoffEvidence, type SharedHandoffRequest } from "../runtime/codex/shared-handoff";
import { legacyClaudeRef } from "../sessions/own";
import { notARepoRunner } from "./stub-runner";

function fixture() {
  const own = legacyClaudeRef("private-caller");
  const head = "a".repeat(40);
  const plan = { kind: "joined", recordHead: "b".repeat(40) } as const;
  const request: SharedHandoffRequest = {
    shared: true, cwd: "/private/project", runtime: "claude", generation: "private-generation", expectedOwn: own,
    codexRoot: "/private/codex", claudeRoot: "/private/claude", revision: "private-revision", action: "handoff",
    target: { spec: "alpha", phase: "1", docs: "main", defaultBranch: "main", head, branch: "feat/alpha" },
    receipt: { schema: 1, nonce: "private-nonce", binding: "private-binding", claim: "private-claim",
      pickup: "private-pickup", registration: { kind: "registered", sha: head } },
    plan, head, note: "Private note.\n",
  };
  const unexpected = (): never => { throw Error("unexpected private data"); };
  const deps: NonNullable<Parameters<typeof runSharedHandoff>[1]> = {
    own, holder: { user: "private-user", host: "private-host" }, runner: notARepoRunner,
    installations: [], inspectCandidate: unexpected, read: unexpected, cycle: unexpected, now: unexpected,
  };
  return { request, deps, plan };
}

test("private handoff checks distinguish the caller, installed pair and joined approval without disclosing inputs", async () => {
  const { request, deps, plan } = fixture();
  const attempt = { digest: "private-digest", turn: "private-turn" };
  const send = (board: string) => runSharedHandoff(request, deps, undefined,
    { board, main: request.head, commits: [] }, undefined, attempt);
  const result = await send("other");
  expect(result).toEqual({ ok: false, reason: "verify the exact shared entry, claim and committed phase note before handoff" });
  for (const [stage, run] of [
    ["request", () => runSharedHandoff({ ...request, note: "" }, deps)],
    ["installed-pair", () => runSharedHandoff(request)],
    ["owner", () => runSharedHandoff({ ...request, expectedOwn: legacyClaudeRef("other") }, deps)],
    ["joined-board", () => send("other")],
    ["joined-commits", () => send(plan.recordHead)],
    ["entry-path", () => runSharedHandoff(request, deps)],
  ] as const) {
    expect(await withSharedHandoffEvidence(run)).toEqual({ result, refusal: { stage } });
  }
});

test("exceptions report only the check name and stay local to one QA invocation", async () => {
  const { request, deps } = fixture();
  const send = () => runSharedHandoff(request, { ...deps, runner: { run() { throw Error(request.cwd); } } });
  const { result, refusal } = await withSharedHandoffEvidence(send);
  expect(refusal).toEqual({ stage: "entry-path", threw: true });
  expect(result).toEqual(await send());
  expect(JSON.stringify(result)).not.toContain(request.cwd);
  expect((await withSharedHandoffEvidence(async () => result)).refusal).toBeUndefined();
});
