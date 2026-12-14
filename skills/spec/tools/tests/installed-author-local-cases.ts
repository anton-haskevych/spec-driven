import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { authorInput, seedAuthorPreview } from "./installed-author-fixture";
import { dir, quote, slug } from "./planning-fixture";
import { planningSession } from "./planning-live-cases";

export async function installedAuthorPreview(repo: TestRepo, pilot: WorkingCopy) {
  const marker = seedAuthorPreview(repo, pilot);
  const { pkg, next, invoke, sessions, head, answer, refs } = planningSession(repo, pilot);
  const { cwd, original, home, root, revision, installer, catalog, runScript } = pkg;
  const entry = join(import.meta.dir, "installed-author-local.ts");
  const args = [home, root, installer, join(home, "i.sock"), revision];
  const snapshot = () => ({ head: head(), originalHead: repo.git("rev-parse", "HEAD"), refs: refs(),
    pilot: readdirSync(join(cwd, ".git")).sort(), original: readdirSync(join(original, ".git")).sort() });
  const before = snapshot();
  const run = (mode: string, env?: Record<string, string>) => runScript(entry, [...args, mode], {}, env);
  async function select(mode: "idea" | "prep") {
    const input = authorInput(root, mode);
    const printed = await runScript(entry, ["--input", root, mode], {});
    expect(JSON.parse(printed.out)).toEqual(input);
    const message = next(input[0].text);
    message.content = [...input];
    return message;
  }
  try {
    // The installer may omit tests/ without changing --assets.
    expect(existsSync(join(root, "skills/spec/tools/tests"))).toBeFalse();
    renameSync(marker, marker + ".off");
    expect((await run("idea")).code).toBe(1);
    renameSync(marker + ".off", marker);
    for (const mode of ["reply", "create", "review", "publish"]) expect((await run(mode)).code).toBe(1);
    expect((await run("idea", { CODEX_HOME: installer })).code).toBe(1);
    expect((await run("idea", { GIT_DIR: join(original, ".git") })).code).toBe(1);
    pilot.git("remote", "add", "origin", repo.origin);
    expect((await run("idea")).code).toBe(1);
    pilot.git("remote", "remove", "origin");
    expect(sessions.methods.size + catalog.methods.size).toBe(0);

    const first = await select("idea");
    const idea = await run("idea");
    expect(idea.code, idea.error).toBe(0);
    expect(idea.out).toContain(ideaPaths(slug).closed);
    expect(idea.out).toContain(quote);
    expect(idea.out).toContain("shipping (open): src/cart.ts");
    expect(idea.out).not.toContain("Approve idea");
    const second = await select("prep");
    first.content.reverse();
    expect((await run("prep")).code).toBe(1);
    first.content.reverse();
    // Other installed controllers put the skill first. That shape fails prep.
    second.content.reverse();
    expect((await invoke({ action: "prep" })).code).toBe(1);
    second.content.reverse();
    const prep = await run("prep");
    expect(prep.code, prep.error).toBe(0);
    expect(prep.out).toContain(quote);
    expect((await run("preview")).code).toBe(1);
    const reply = answer(prep.out, "research");
    const exact = reply.content;
    reply.content = [{ type: "text", text: "yes, but wait" }];
    expect((await run("preview")).code).toBe(1);
    reply.content = exact;
    first.content.reverse();
    expect((await run("preview")).code).toBe(1);
    first.content.reverse();
    const preview = await run("preview");
    expect(preview.code, preview.error).toBe(0);
    expect(preview.out).toContain("Plan for ");
    expect(preview.out).toContain("Gate: owner approval");
    expect(preview.out).toContain("Stop at the preview");
    expect(preview.out).not.toContain("Approve create");
    expect(existsSync(join(cwd, dir, "progress.md"))).toBeFalse();
    const after = snapshot();
    const receipts = readdirSync(join(cwd, ".git")).filter(name => /^spec-driven-proposal-[a-f0-9]{64}$/.test(name));
    expect(receipts).toHaveLength(2);
    const saved = receipts.map(file => JSON.parse(readFileSync(join(cwd, ".git", file), "utf8")));
    expect(saved).toContainEqual(expect.objectContaining({ step: "research", question: prep.out.trimEnd(), binding: expect.stringMatching(/^[a-f0-9]{64}$/) }));
    expect(saved).toContainEqual(expect.objectContaining({ step: "create", question: expect.stringContaining("Plan for " + slug), binding: expect.stringMatching(/^[a-f0-9]{64}$/) }));
    expect(after).toEqual({ ...before, pilot: [...before.pilot, ...receipts].sort() });
    for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
    expect(sessions.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list", "thread/items/list"]));
    expect(catalog.methods).toEqual(new Set(["plugin/installed", "skills/list"]));
  } finally {
    sessions.stop();
    catalog.stop();
  }
}
