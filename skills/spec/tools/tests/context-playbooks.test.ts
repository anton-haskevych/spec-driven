import { expect, test } from "bun:test";
import { contextPack } from "../commands/context";
import { executePack, type PackInput } from "../context/packs";
import { loadPackReferences } from "../context/references";
import type { Playbook } from "../playbook/playbooks";
import { renderPlaybooks } from "../playbook/render";
import { contextDeps, createContextFixture } from "./context-fixture";
import { phaseState } from "./factories";

function book(name: string, body: string): Playbook {
  return { name, file: name + ".md", match: { domain: ["billing"] }, body };
}

function block(playbooks: Playbook[], playbook?: string, guide = "---\ndomain: billing\n---") {
  const phase = phaseState({ id: "1", playbook, entry: "work" });
  const input: PackInput = {
    state: { spec: { name: "one", dir: "/nonexistent/one" }, hasProgress: true, phases: [phase] },
    doctor: Array(6).fill("unrelated error").join("\n"), lessons: [], relations: "none",
    ready: { ready: [phase], waiting: [], edgesDeclared: false }, held: new Map(), playbooks,
  };
  const refs = loadPackReferences((file) => file === "CLAUDE.md" ? guide : undefined);
  const pack = executePack(input, phase, "chosen", refs);
  return pack.slice(pack.indexOf("### Playbooks"), pack.indexOf("### Read now")).trimEnd();
}

test("a missing exact phase override is visible independently of the doctor excerpt", () => {
  const missing = block([book("release", "instructions")], "Release");
  expect(missing).toContain("Missing — docs/specs/_playbook/Release.md");
  expect(missing).toContain("Stop");
  expect(missing).toContain("instructions");
  expect(block([], "release")).toContain("Missing — docs/specs/_playbook/release.md");
});

test("the last character fits, the next requires recovery inside the aggregate budget", () => {
  const overhead = block([book("tax", "x")]).length - 1;
  const body = "x".repeat(3000 - overhead);
  const full = block([book("tax", body)]);
  expect(full).toHaveLength(3000);
  expect(full).toContain("Complete");
  expect(full).toEndWith(body);
  const cut = block([book("tax", body + "!")]);
  expect(cut.length).toBeLessThanOrEqual(3000);
  expect(cut).toContain("Partial — read tax.md");
  expect(cut).not.toContain("!");
});

test("long guidance cannot bury later playbooks, including the named one", () => {
  const long = book("billing", "x".repeat(4001));
  const cut = block([long, book("tax", "hidden"), book("release", "later")], "release");
  expect(cut.length).toBeLessThanOrEqual(3000);
  expect(cut).toContain("Partial — read billing.md");
  expect(cut).toContain("Linked — read tax.md");
  expect(cut).toContain("Linked — read release.md");
  expect(cut).not.toMatch(/hidden|later/);
  expect(renderPlaybooks([long])).toContain("[clipped at 4000 characters; read docs/specs/_playbook/billing.md for the rest]");
  expect(renderPlaybooks([book("tax", "x".repeat(4000))])).not.toContain("clipped");
});

test("an overflowing list gives a bounded way to reconstruct matches and the override", () => {
  const books = Array.from({ length: 240 }, (_, i) => book("rule-" + i, "text"));
  const cut = block(books, "rule-239");
  expect(cut.length).toBeLessThanOrEqual(3000);
  expect(cut).toContain("docs/specs/_playbook");
  expect(cut).toMatch(/match.*CLAUDE.md/);
  expect(cut).toContain("rule-239.md");
});

test("invalid guide metadata leaves matching unresolved while the override still loads", async () => {
  const { project, write, cleanup } = createContextFixture();
  try {
    write("CLAUDE.md", "---\ndomain: [billing\n---\n");
    write("phases/phase-2.md", "---\nplaybook: tax\n---\n- [ ] edit");
    write("../_playbook/tax.md", "---\nmatch: { domain: growth }\n---\nTax rules.");
    const pack = await contextPack(project, { mode: "execute", name: "checkout" }, contextDeps());
    expect(pack).toContain("Tax rules.");
    expect(pack).toContain("Partial — verify playbook matches against CLAUDE.md");
  } finally {
    cleanup();
  }
});
