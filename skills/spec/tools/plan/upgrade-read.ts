import type { GhClient } from "../pr/gh";
import type { PhaseDoc } from "./docs/phase-doc";
import type { ReadSpecFile } from "../core/spec-docs";
import { prSeenOf } from "./pr-observed";
import { specCardSeed } from "../cards/spec-card";
import { notesFromFiles } from "./upgrade-notes";
import { prDocsFromFiles, specFieldsFromFiles, type CopiedFromFiles } from "./upgrade";

// `left`: PR numbers the files link that no group could take.
export function copyFromFiles(read: ReadSpecFile, spec: string, phases: readonly PhaseDoc[], gh: GhClient | undefined): CopiedFromFiles & { left: string[] } {
  const claudeMd = read("CLAUDE.md") ?? "";
  const fields = specFieldsFromFiles(claudeMd);
  const seen = (number: number) => {
    const view = gh?.prView(number);
    return view?.ok ? prSeenOf(view.value) : undefined;
  };
  const { prs, left } = prDocsFromFiles(spec, phases, read("pr-opening.md") ?? "", seen);
  return { fields, prs, notes: notesFromFiles(read, phases), card: specCardSeed(claudeMd, spec, read("product-brief.md")), left };
}
