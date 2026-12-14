import { expect } from "bun:test";
import type { WorkingCopy } from "./git-repo";
import { dir } from "./planning-fixture";

export function corrections(pilot: WorkingCopy, answer?: string, path = "technical.md") {
  const read = (path: string) => pilot.git("show", "HEAD:" + dir + "/" + path);
  const note = answer ?? "Cover zero totals in the cart tests.";
  const edits = [{ path, text: read(path) + "\n\n" + note + "\n" }];
  if (answer) edits.unshift(
    { path: "ledger/INDEX.md", text: read("ledger/INDEX.md") + "\n\n## Decisions\n\n- `decision-rounding.md` — [phase 1] — Round half cents up\n" },
    { path: "ledger/decision-rounding.md", text: "---\nkind: decision\napplies-to: [phase 1]\ncreated: 2026-12-12T12:00:00Z\n---\n# Rounding\n\n"
      + answer + ". Rounding down would reduce savings.\n" },
  );
  return edits;
}

type File = { path: string; text: string };
export function verifyChanges(pilot: WorkingCopy, base: string, draft: File & { edits: File[] }) {
  const files = [draft, ...draft.edits];
  expect(pilot.git("diff", "--name-only", base).split("\n")).toEqual(files.map(f => dir + "/" + f.path).sort());
  for (const file of files) expect(pilot.git("show", "HEAD:" + dir + "/" + file.path)).toBe(file.text.trimEnd());
}
