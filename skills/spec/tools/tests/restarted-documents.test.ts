import { expect, test } from "bun:test";
import type { OnOrigin } from "../context/on-origin";
import { pickUp } from "../context/pick-up";
import { prDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";
import { stubRunner } from "./stub-runner";

// The old branch of a squashed PR would bring back what main removed since. Once it started again it has the newest notes.
test.each([["lacks the merge", false], ["started again", true]] as const)("a phase whose branch %s is picked up with the documents of that branch: %p", (_name, has) => {
  const docs = { ...joinedDocs("alpha", [phaseDoc({ id: "1", tasks: [task({ id: "1.1" })] })], { layout: 4 }), [prDocPath("alpha", "default")]: prDoc({ group: "default", branch: "feat/alpha", number: 7, state: "merged", mergedSha: "merge" }) };
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(docs) }), state = plans.state({ name: "alpha", dir: "/crm/docs/specs/alpha" });
  const runner = stubRunner([
    [["git", "cat-file", "-e", "merge^{commit}"], {}],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", "merge", "tip"], { code: has ? 0 : 1 }],
    [["git", "merge-tree"], { stdout: "tree\0" }],
    [["git", "diff", "--name-only", "--no-renames", "--relative", "-z", "HEAD", "tree"], { stdout: "design.md\0" }],
    [["git", "diff"], {}], [["git", "ls-files"], {}], [["git", "rev-parse", "--show-prefix"], {}],
  ]);
  const origin: OnOrigin = { claims: [], isFresh: true, branch: () => ({ ok: true, value: "tip" }), copies: () => ({ found: { ok: true, value: [] }, missing: [] }) };
  const { lines } = pickUp({ projectDir: "/crm", runner, plans, state, held: new Map(), now: new Date(0) }, ({ phases }) => phases[0], origin);
  expect(lines.some((line) => line.startsWith("Spec documents: design.md is newer on origin/feat/alpha"))).toBe(has);
});
