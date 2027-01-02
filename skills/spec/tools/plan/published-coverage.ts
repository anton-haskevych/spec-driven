import type { Git } from "../core/git";
import { LAND_ATTEMPTS, RETRY, retryRaces } from "../core/land-on-ref";
import type { CommittedDocs } from "../core/spec-docs";
import type { RecordView } from "../record/view";
import { effectiveSpec } from "../cards/delivery";
import { specCard } from "../cards/spec-card";
import { documentsAt } from "../mainline/main-documents";
import { watchMain, type HeardMain } from "../mainline/main-moved";
import { publishedSettings } from "../playbook/settings";
import { pinDefault } from "../publish/snapshot";
import type { RecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { validateRecordDoc } from "./kinds";

export function publishedCard(view: RecordView, docs: CommittedDocs, name: string, at: string) {
  const files = docs.named(name);
  const claude = files[0]?.read("CLAUDE.md");
  if (files.length > 1 || (files.length === 1 && claude === undefined)) return { refused: "Cannot verify published files for " + name };
  const brief = files[0]?.read("product-brief.md");
  const facts = effectiveSpec(view, name, () => claude === undefined ? undefined : { claude, ...(brief && { brief }) });
  if (!facts || facts === "deleted") return { refused: "Cannot read the status of " + name };
  return specCard(view, name, facts.seed, at, facts.fields);
}

// Nobody asks for this card again, so when main moves while the board is written, it starts over with the new one.
export async function coverPublishedSpec(git: Git, branch: string, port: RecordPort, name: string, at: string, heardMain: HeardMain): Promise<string> {
  const unconfirmed = (reason: string) => `Card coverage for ${name} is unconfirmed. ${reason}`;
  return retryRaces(LAND_ATTEMPTS, async () => {
    const movedFrom = watchMain(heardMain);
    const pinned = pinDefault(git, branch);
    if (!pinned.ok) return unconfirmed(pinned.reason);
    const docs = documentsAt(git, pinned.value);
    if (!docs.ok) return unconfirmed(docs.reason);
    const { settings, problems } = publishedSettings(docs.value);
    if (problems.length || !settings.board.record || settings.docs !== "main" || !docs.value.named(name).length) return "";
    let confirmed: string | undefined, hasMoved = false;
    const result = await writeRecord(port, view => {
      hasMoved = movedFrom(pinned.value);
      if (hasMoved) return { refused: "main moved" };
      const made = publishedCard(view, docs.value, name, at);
      if (!made) return { unchanged: true };
      if ("refused" in made) return made;
      confirmed = made.id;
      return { ops: made.ops, message: `record: cover ${name} with ${made.id}` };
    }, { validate: validateRecordDoc });
    if (hasMoved) return RETRY;
    if (result.kind === "unchanged") return "";
    if (result.kind === "landed") return `Work on ${name} continues on ${confirmed}.`;
    return unconfirmed(result.kind === "invalid" ? result.problems.join("; ") : result.kind === "conflict" ? result.path : result.reason);
  }, unconfirmed(`${branch} keeps moving`));
}
