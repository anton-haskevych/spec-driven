import { expect, spyOn, test } from "bun:test";
import { contextPack } from "../commands/context";
import * as references from "../context/references";
import { contextDeps, createContextFixture } from "./context-fixture";

test("simultaneous limits preserve recovery and warn before a host could cut the envelope", async () => {
  const { project, write, cleanup } = createContextFixture();
  try {
    write("CLAUDE.md", "---\nstatus: active\ndomain: billing\n---\n".padEnd(3001, "g"));
    write("phases/phase-2.md", "---\npr: A\nplaybook: release\n---\n## Deliverables\n- [ ] edit `src/Checkout.java`\n\n".padEnd(8001, "p"));
    write("ledger/INDEX.md", "- `gotcha-a.md` — [phase 2] — lock".padEnd(5990, "l") + "\n- `gotcha-b.md` — [phase 2] — review");
    write("code-map.md", "| `src/Checkout.java` | ".padEnd(2980, "c") + " |\n| `src/Checkout.java` | extra row |");
    write("design.md", "linked design");
    write("technical.md", "linked technical");
    write("../_playbook/billing.md", "---\nmatch: { domain: billing }\n---\n" + "b".repeat(4001));
    write("../_playbook/release.md", "---\nmatch: { domain: shipping }\n---\nRelease rules.");
    write("in-flight/phase-2.md", "h".repeat(7999) + "!");
    write("in-flight/pr-A.md", "read the PR note");
    write("in-flight.md", "read the legacy note");

    const pack = await contextPack(project, { name: "checkout", mode: "execute" }, contextDeps());
    expect(pack).toStartWith('<spec-pack spec="checkout" mode="execute">');
    expect(pack).toContain("Partial — read phases/phase-2.md");
    expect(pack).toContain("Inspect ledger/INDEX.md for phase 2");
    expect(pack).toContain("Partial — inspect code-map.md");
    expect(pack).toContain("Partial — read CLAUDE.md");
    expect(pack).toContain("Partial — read billing.md");
    expect(pack).toContain("Linked — read release.md");
    expect(pack).toContain("Linked — design.md");
    expect(pack).toContain("Linked — technical.md");
    expect(pack).toContain("h".repeat(7999) + "!");
    expect(pack).toContain("in-flight/pr-A.md");
    expect(pack).toContain("in-flight.md");
    expect(pack).not.toMatch(/read the (PR|legacy) note/);
    expect(pack).toEndWith("</spec-pack>");
    const interrupted = pack.slice(0, 30_000);
    expect(interrupted).not.toContain("</spec-pack>");
    expect(interrupted.slice(0, 400)).toContain("recover the full result");
    const orientation = await contextPack(project, { name: "checkout", mode: "resume" }, contextDeps());
    expect(orientation.slice(0, 400)).toContain("closing spec-pack tag");
    expect(orientation).toContain("in-flight/pr-A.md");
  } finally {
    cleanup();
  }
});

test("only execute invokes the deep reference loader, once for the selected phase", async () => {
  const { project, cleanup } = createContextFixture();
  const load = spyOn(references, "loadPackReferences");
  try {
    for (const mode of ["status", "resume", "route", "chat"]) {
      const pack = await contextPack(project, { name: "checkout", mode }, contextDeps());
      if (mode === "chat") expect(pack).toBe("");
      expect(pack).not.toContain("### Read now");
    }
    expect(load).not.toHaveBeenCalled();
    await contextPack(project, { name: "checkout", mode: "execute" }, contextDeps());
    expect(load).toHaveBeenCalledTimes(1);
  } finally {
    load.mockRestore();
    cleanup();
  }
});

test("a bounded execute pack delivers full worker references and preserves missing document stops", async () => {
  const { project, write, cleanup } = createContextFixture();
  try {
    const design = "Worker design".padEnd(4001, "x") + " end";
    write("design.md", design);
    const load = () => contextPack(project, { name: "checkout", mode: "execute" }, contextDeps({ inlineReferences: true }));
    const incomplete = await load();
    expect(incomplete).toContain(design);
    expect(incomplete).toContain("Missing — technical.md. Stop until available.");
    write("technical.md", "Technical constraints for the reviewer.");
    const complete = await load();
    expect(complete).toContain("Technical constraints for the reviewer.");
    expect(complete).not.toContain("Read now (not inlined)");
    expect(complete).toEndWith("</spec-pack>");
    const ordinary = await contextPack(project, { name: "checkout", mode: "execute" }, contextDeps());
    expect(ordinary).toContain("Linked — design.md");
    expect(ordinary).not.toContain(design);
  } finally { cleanup(); }
});
