import { expect, test } from "bun:test";
import { preservesParent, researchProposal } from "../runtime/codex/planning-spin-off";
import { dir, slug } from "./planning-fixture";

const stub = { status: "prep", related: [{ checkout: "Waiting for discounts" }], needs: ["pricing"],
  "needs-deployed": ["billing"], "same-files-as": ["shipping"], owner: "A", priority: "p1", due: "2026-12-31" };
const seed = { spec: slug, stub };

test("the ordinary research question remains identical, and the approved seed is added only when present", () => {
  const selected = { endpoint: "/selected.sock", plugin: "spec-driven", message: "first", skillPath: "/plugin/skills/spec/SKILL.md" };
  const pin = [selected.endpoint, selected.plugin, selected.message, selected.skillPath];
  const binding = Bun.CryptoHasher.hash("sha256", JSON.stringify(pin), "hex").slice(0, 16);
  const head = "a".repeat(40);
  const brief = "A  brief.\n";
  const original = "Brief saved locally at " + head + " (session " + binding + ")\n\n" + brief;
  expect(researchProposal(selected, head, brief)).toBe(original);
  const evidence = "## Spin-off from checkout\n\n> Keep  both discounts.\n";
  expect(researchProposal(selected, head, brief, evidence)).toBe(original + "\n\n" + evidence);
});
const draft = (data: object, path = "CLAUDE.md") => [{ path: dir + "/" + path,
  text: "---\n" + JSON.stringify(data) + "\n---\n# New plan\n" }];

test("the approved draft can update the title and status while retaining the seed's parent references", () => {
  const text = draft({ ...stub, status: "draft", area: ["shop"] });
  expect(preservesParent(seed, text)).toBeTrue();
  expect(preservesParent(seed, draft(stub, "ledger/CLAUDE.md"))).toBeFalse();
  expect(preservesParent(seed, draft({ ...stub, related: [{ checkout: "Different decision" }] }))).toBeFalse();
  for (const key of ["related", "needs", "needs-deployed", "same-files-as", "owner", "priority", "due"]) {
    expect(preservesParent(seed, draft({ ...stub, [key]: undefined })), key).toBeFalse();
  }
});
