import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { authorFixture } from "./planning-entry-cases";
import { brief, dir, quote, research, slug, stub } from "./planning-fixture";

export function prepAuthor(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const author = authorFixture(repo, pilot, runner);
  author.native.messages.set("initial", "prep " + slug);
  author.selections.set("initial", 0);
  const prep = { ...author.common, action: "prep" } as const;
  const confirm = async (text?: string) => {
    const result = await author.run(text === undefined ? prep : { ...prep, brief: text });
    if (!result.ok) throw Error(result.reason);
    return result.value;
  };
  return { ...author, prep, confirm };
}

export async function savedApproval(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const product = dir + "/product-brief.md";
  const saved = brief + "\n## Original idea\n\n" + quote + "\n";
  stub(pilot);
  pilot.write(product, saved);
  research(pilot);
  pilot.commitAll("Saved cart brief and research");
  const base = pilot.git("rev-parse", "HEAD");
  const { common, native, confirm, reply, run, plugin } = prepAuthor(repo, pilot, runner);
  const question = await confirm();
  expect(question).toContain(saved);
  reply("research", question);
  const propose = { ...common, ...completePlan("propose") };
  const researchReply = native.messages.get("research")!;
  native.messages.set("research", "yes, but wait");
  expect((await run(propose)).ok).toBeFalse();
  native.messages.set("research", researchReply);
  const design = await run(propose);
  if (!design.ok) throw Error(design.reason);
  for (const file of propose.files) expect(design.value).toContain(file.text);
  reply("create", design.value);
  const create = { ...common, ...completePlan("create") };
  const createReply = native.messages.get("create")!;
  native.messages.set("create", researchReply);
  expect((await run(create)).ok).toBeFalse();
  native.messages.set("create", createReply);
  native.questions.set("research", design.value + " changed");
  expect((await run(create)).ok).toBeFalse();
  native.questions.set("research", design.value);
  plugin.enabled = false;
  expect((await run(create)).ok).toBeFalse();
  plugin.enabled = true;
  expect(pilot.git("rev-parse", "HEAD")).toBe(base);
  expect(existsSync(join(pilot.dir, dir, "progress.md"))).toBeFalse();
  expect(await run(create)).toMatchObject({ ok: true, value: expect.stringContaining("publication pending") });
  const created = pilot.git("rev-parse", "HEAD");
  expect((await run(create)).ok).toBeFalse();
  expect(pilot.git("rev-list", "--parents", "-1", "HEAD")).toBe(created + " " + base);
  expect(pilot.git("show", "HEAD:" + product)).toBe(saved.trim());
  expect(pilot.git("status", "--porcelain")).toBe("");
}
