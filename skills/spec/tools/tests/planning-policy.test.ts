import { expect, test } from "bun:test";
import { createTree } from "./tree";
import { planningBody } from "../context/planning";
import { dir, research, slug, stub } from "./planning-fixture";

test("prep uses existing project rules and playbooks", () => {
  const tree = createTree();
  try {
    tree.write("AGENTS.md", "Root rules");
    tree.write("docs/specs/_playbook/pricing.md", "---\nmatch: { area: [shop] }\n---\nCheck every currency.\n");
    tree.spec(slug, { "CLAUDE.md": "---\nstatus: prep\narea: [shop]\n---\n" });
    const pack = planningBody(tree.root, { mode: "prep", spec: slug });
    expect(pack).toContain("AGENTS.md");
    expect(pack).toContain("Check every currency.");
  } finally { tree.cleanup(); }
});

test("resumed prep keeps the approval stop and directs the next wave using nonempty findings", () => {
  const tree = createTree();
  try {
    const resume = () => planningBody(tree.root, { mode: "prep", spec: slug });
    stub(tree);
    tree.write(dir + "/research/wave-0.md", "---\nlens: inherited\nwave: 0\n---\nEarlier findings\n");
    expect(resume()).toContain("continue implementation recon");
    research(tree);
    tree.write(dir + "/research/2026-12-11-craft-cart.md", "---\nlens: craft\n---\n");
    const partial = resume();
    expect(partial).toContain("stop for user confirmation");
    expect(partial).toContain("continue with the craft wave");
    research(tree);
    const complete = resume();
    expect(complete).toContain("stop for user confirmation");
    expect(complete).toContain("lock check for both lenses");
    expect(complete).toContain("offer create in this same session");
  } finally { tree.cleanup(); }
});
