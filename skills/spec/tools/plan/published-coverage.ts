import type { Git } from "../core/git";
import { effectiveSpec } from "../cards/delivery";
import { specCard } from "../cards/spec-card";
import { documentsAt } from "../mainline/main-documents";
import { publishedSettings } from "../playbook/settings";
import { pinDefault } from "../publish/snapshot";
import type { RecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { validateRecordDoc } from "./kinds";

// The main and record tips can both move between attempts.
export async function coverPublishedSpec(git: Git, branch: string, port: RecordPort, name: string, at: string) {
  let confirmed: string | undefined;
  const result = await writeRecord(port, view => {
    const pinned = pinDefault(git, branch);
    if (!pinned.ok) return { refused: pinned.reason };
    const docs = documentsAt(git, pinned.value);
    if (!docs.ok) return { refused: docs.reason };
    const { settings, problems } = publishedSettings(docs.value);
    if (problems.length || !settings.board.record || settings.docs !== "main") return { unchanged: true };
    const files = docs.value.named(name);
    if (!files.length) return { unchanged: true };
    const claude = files[0]?.read("CLAUDE.md");
    if (files.length !== 1 || claude === undefined) return { refused: `Cannot verify ${name} on ${branch}` };
    const brief = files[0]?.read("product-brief.md");
    const facts = effectiveSpec(view, name, () => ({ claude, ...(brief && { brief }) }));
    if (!facts || facts === "deleted") return { refused: `Cannot read the status of ${name}` };
    const made = specCard(view, name, facts.seed, at, facts.fields);
    if (!made) return { unchanged: true };
    if ("refused" in made) return made;
    confirmed = made.id;
    return { ops: made.ops, message: `record: cover ${name} with ${made.id}` };
  }, { validate: validateRecordDoc });
  if (result.kind === "unchanged") return "";
  if (result.kind === "landed") return `Work on ${name} continues on ${confirmed}.`;
  const reason = result.kind === "invalid" ? result.problems.join("; ") : result.kind === "conflict" ? result.path : result.reason;
  return `Card coverage for ${name} is unconfirmed. ${reason}`;
}
