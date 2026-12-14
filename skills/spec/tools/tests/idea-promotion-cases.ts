import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { withCapturedAuthor } from "./planning-entry-cases";
import { brief, dir, quote, slug } from "./planning-fixture";

const { open, closed } = ideaPaths(slug);
const product = dir + "/product-brief.md";
const saved = brief + "\n\n## Original idea\n\n" + quote + "\n";

async function stale(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  await withCapturedAuthor(repo, pilot, runner, async ({ run, common, native }) => {
    native.turns[1]!.id = "different";
    const before = pilot.git("rev-parse", "HEAD");
    expect((await run({ ...common, action: "prep", brief })).ok).toBeFalse();
    expect(pilot.git("rev-parse", "HEAD")).toBe(before);
    expect(pilot.git("status", "--porcelain")).toBe("");
  });
}

async function once(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  await withCapturedAuthor(repo, pilot, runner, async author => {
    const { native, common, run, reply } = author;
    const promote = { ...common, action: "prep", brief } as const;
    const head = () => pilot.git("rev-parse", "HEAD");
    const captured = head();
    const original = repo.git("rev-parse", "HEAD");
    native.turns[1]!.id = "different";
    expect((await run(promote)).ok).toBeFalse();
    native.turns[1]!.id = "approved";
    expect(head()).toBe(captured);
    const result = await run(promote);
    if (!result.ok) throw Error(result.reason);
    const promoted = head();
    expect(pilot.git("rev-parse", "HEAD^")).toBe(captured);
    expect(readFileSync(join(pilot.dir, product), "utf8")).toBe(saved);
    expect(result.value).toContain(saved);
    expect(pilot.git("ls-files", "--", open, closed)).toBe(closed);
    expect((await run(promote)).ok).toBeFalse();
    reply("research", result.value);
    const research = { ...common, action: "research" } as const;
    const text = native.messages.get("research")!;
    native.messages.set("research", "yes, but pause");
    expect((await run(research)).ok).toBeFalse();
    native.messages.set("research", text);
    expect(await run(research)).toMatchObject({ ok: true, value: expect.stringContaining("research only") });
    native.turns.shift();
    native.turns[0]!.status = "inProgress";
    native.questions.delete("promote");
    pilot.git("read-tree", "-m", "-u", promoted, captured);
    pilot.git("update-ref", "HEAD", captured, promoted);
    expect((await run({ ...promote, brief: "Another brief" })).ok).toBeFalse();
    expect(head()).toBe(captured);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(repo.git("rev-parse", "HEAD")).toBe(original);
    expect(repo.git("status", "--porcelain")).toBe("");
  });
}

function conflict(kind: "index" | "board") {
  return async (repo: TestRepo, pilot: WorkingCopy, runner: Runner) => {
    let stages = 0;
    const observed: Runner = { run(argv, options) {
      const result = runner.run(argv, options);
      if (argv.includes("read-tree") && argv.includes("-u") && !result.code) stages++;
      return result;
    } };
    await withCapturedAuthor(repo, pilot, observed, async author => {
      const { common, history, run } = author;
      const captured = pilot.git("rev-parse", "HEAD");
      const promote = () => run({ ...common, action: "prep", brief });
      const compete = () => {
        if (kind === "board") return repo.git("update-ref", RECORD_REF, "HEAD");
        const blob = repo.git("hash-object", "-w", ".git/HEAD");
        return repo.git("update-index", "--add", "--cacheinfo", "100644," + blob + "," + open);
      };
      const remove = () => kind === "board" ? repo.git("update-ref", "-d", RECORD_REF)
        : repo.git("update-index", "--force-remove", "--", open);
      compete();
      expect((await promote()).ok).toBeFalse();
      expect(stages).toBe(0);
      remove();
      history.onTurns = () => {
        if (!stages) return;
        history.onTurns = undefined;
        compete();
      };
      expect(await promote()).toMatchObject({ ok: false, reason: expect.stringContaining("Inspect staged local files") });
      expect(stages).toBe(1);
      expect(pilot.git("rev-parse", "HEAD")).toBe(captured);
      expect(pilot.git("show", ":" + product)).toBe(saved.trim());
      if (kind === "board") expect(repo.git("rev-parse", RECORD_REF)).toBe(repo.git("rev-parse", "HEAD"));
      else expect(repo.git("ls-files", "--", open)).toBe(open);
      remove();
      pilot.git("restore", "--source=HEAD", "--staged", "--worktree", "--", open, closed, product, dir + "/CLAUDE.md");
      expect((await promote()).ok).toBeFalse();
      expect(stages).toBe(1);
      expect(pilot.git("status", "--porcelain")).toBe("");
    });
  };
}

export const ideaPromotionCases = [
  ["direct prep cannot authorize a stale capture reply", stale],
  ["the exact author promotes only once even after restoring capture HEAD", once],
  ["a late original index change preserves staged work and spends approval", conflict("index")],
  ["a late board ref preserves staged work and spends approval", conflict("board")],
] as const;
