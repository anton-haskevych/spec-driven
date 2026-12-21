import { expect } from "bun:test";
import { renameSync } from "node:fs";
import { join } from "node:path";
import type { WorkingCopy } from "./git-repo";
import { dir, spec } from "./planning-save";

type Author = (...args: string[]) => Promise<string>;

export async function validateAuthorEdits(repo: WorkingCopy, phase: string, guide: string,
  codex: Author, claude: Author, requests: string[]) {
  const original = "research/wave-1.md", moved = "research/renamed.md";
  const path = (name: string) => join(repo.dir, dir, name);
  const command = (...files: string[]) => ["doctor", spec, ...files.flatMap(file => ["--file", file])];
  const files = ["CLAUDE.md", original, phase, "progress.md", "product-brief.md"];
  const check = async (...selected: string[]) => {
    requests.length = 0;
    const result = await codex(...command(...selected));
    expect(requests).toEqual(["thread/read"]);
    expect(await claude(...command(...selected))).toBe(result);
    return result;
  };

  repo.write(dir + "/CLAUDE.md", guide.replace("status:", "owner: Sam\nstatus:"));
  renameSync(path(original), path(moved));
  const single = await check("CLAUDE.md");
  expect(single).toContain("owner");
  expect(single).not.toContain("status");
  const batch = await check(...files, moved);
  expect(batch).toContain("2 errors");
  expect(batch).toContain(single.slice(single.indexOf("\n") + 1));
  expect(batch).toContain(original + ": error");
  for (const file of [...files.slice(2), moved]) expect(batch).toContain(file + ": clean");

  repo.write(dir + "/CLAUDE.md", guide);
  renameSync(path(moved), path(original));
  expect(await check(...files)).toStartWith("doctor: clean (5 files)");
}
