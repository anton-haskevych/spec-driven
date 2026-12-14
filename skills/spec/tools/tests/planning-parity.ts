import { expect } from "bun:test";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { dir, research, slug, stub } from "./planning-fixture";
import { planningSession } from "./planning-live-cases";

export async function planningParity(repo: TestRepo, pilot: WorkingCopy) {
  stub(pilot);
  pilot.commitAll("Local brief");
  const f = planningSession(repo, pilot);
  const start = f.head();
  try {
    f.next("prep " + slug);
    const question = await f.pending({ action: "prep" });
    expect(question).not.toMatch(/reply exactly|[a-f0-9]{16}/i);
    expect((await f.invoke({ action: "research" })).code).toBe(1);
    f.next("Change the brief to keep both discounts.", question);
    expect((await f.invoke({ action: "research" })).code).toBe(1);
    expect(f.head()).toBe(start);
    const revised = await f.pending({ action: "prep", brief: "# Keep both discounts\n" });
    expect(revised).toContain("Keep both discounts");
    f.next("Looks good!", revised);
    const guidance = await f.pending({ action: "research" });
    research(pilot);
    pilot.commitAll("Record both lenses");
    const base = f.head();
    const offer = guidance.split("\n").find(line => line.startsWith("Ready to write "));
    expect(offer).toBeDefined();
    f.next("Yes, create the spec.", offer);
    const draft = completePlan("propose");
    const proposal = await f.pending(draft);
    expect(proposal).toContain("flow");
    expect(proposal).not.toMatch(/reply exactly|[a-f0-9]{16}/i);
    f.next("Yes, but change the flow.", proposal);
    expect((await f.invoke(completePlan("create"))).code).toBe(1);
    expect(f.head()).toBe(base);
    draft.files.find(file => file.path === "design.md")!.text += "\nShow the combined total first.\n";
    const final = await f.pending(draft);
    f.next("That looks good, go ahead.", final);
    expect((await f.invoke(completePlan("create"))).code).toBe(1);
    await f.pending({ ...draft, action: "create" });
    expect(pilot.git("show", "HEAD:" + dir + "/design.md")).toContain("combined total first");
    expect(pilot.git("rev-parse", "HEAD^")).toBe(base);
    expect(f.turns).toHaveLength(6);
    expect([...f.sessions.methods].some(method => method.endsWith("/start"))).toBeFalse();
  } finally { f.sessions.stop(); f.pkg.catalog.stop(); }
}

export async function researchOnly(repo: TestRepo, pilot: WorkingCopy) {
  stub(pilot);
  research(pilot);
  pilot.commitAll("Reusable prep");
  const f = planningSession(repo, pilot);
  const start = f.head();
  try {
    f.next("prep " + slug);
    f.next("Looks good, but stop after research.", await f.pending({ action: "prep" }));
    await f.pending({ action: "research" });
    expect((await f.invoke(completePlan("propose"))).code).toBe(1);
    expect((await f.invoke(completePlan("create"))).code).toBe(1);
    expect(f.head()).toBe(start);
    expect(f.turns).toHaveLength(2);
    expect([...f.sessions.methods].some(method => method.endsWith("/start"))).toBeFalse();
  } finally { f.sessions.stop(); f.pkg.catalog.stop(); }
}
