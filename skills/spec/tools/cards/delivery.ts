import { parseFrontmatter } from "../core/frontmatter";
import { parseRef } from "../core/phase-ref";
import { specFieldsFrom } from "../graph/spec-fields";
import type { UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";
import { cardDocPath } from "./paths";
import { isoTimestamp } from "../core/schedule";
import type { FileChange } from "../core/land-on-ref";
import { EXPLICIT_STATUS, FIELD_COMMAND, readFieldIntent, setsOpenStatus } from "../plan/ops/field";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { FIELDS_LAYOUT, supportsSpecLayout } from "../record/layout";
import type { GroupPorts } from "../record/next-group";
import { planWrites } from "../record/plan-writes";
import { viewWith } from "../record/view";
import { isCardCommand, canRemoveCoverage, readCardIntent } from "./intents";
import { findCard } from "./plans";
import { missingSpecCards, specCard, specCardSeed } from "./spec-card";

export type PublishedSpec = { claude: string; brief?: string } | "deleted" | undefined;
export type PublishedSpecs = (name: string) => PublishedSpec;

export function cardDependency(change: UnsentChange): string | undefined {
  const intent = isCardCommand(change.command) && readCardIntent(change.args);
  if (!intent || intent.action === "tag-set") return;
  return cardDocPath(intent.action === "source" ? intent.source.card : intent.id);
}

export function coverageDelivery(published: PublishedSpecs): NonNullable<GroupPorts["complete"]> {
  return (change, before, after) => {
    const field = (change.command === FIELD_COMMAND || change.command === EXPLICIT_STATUS) && readFieldIntent(change.args);
    if (field && setsOpenStatus(field)) return restoreCoverage(after, [field.spec], published, isoTimestamp(new Date(change.madeAt)));
    const intent = isCardCommand(change.command) && readCardIntent(change.args);
    if (!intent || !canRemoveCoverage(intent)) return;
    const original = findCard(before, intent.id);
    if (typeof original === "string") return;
    const removed = intent.action === "close" ? original.coveredBy : intent.remove;
    const affected = removed.map(ref => parseRef(ref).target);
    return restoreCoverage(after, affected, published, isoTimestamp(new Date(change.madeAt)));
  };
}

function restoreCoverage(after: RecordView, affected: string[], published: PublishedSpecs, at: string) {
  const changes: FileChange[] = [];
  const recheck: string[] = [];
  const targets = new Map(affected.map(name => [name, {}]));
  for (const name of missingSpecCards(after, targets)) {
    const facts = effectiveSpec(after, name, published);
    if (!facts) return { wait: `Waiting for published status of ${name}` };
    if (facts === "deleted") continue;
    const made = specCard(after, name, facts.seed, at, facts.fields);
    if (!made) {
      if (!facts.joined) recheck.push(name);
      continue;
    }
    if ("refused" in made) return { wait: made.refused };
    const pair = planWrites(after, made.ops, validateRecordDoc);
    if (pair.kind !== "planned") return { wait: `Cannot add a replacement for ${name}` };
    changes.push(...pair.changes);
    after = viewWith(after, pair.changes);
  }
  return { changes, ...(recheck.length && { recheck }) };
}

export function effectiveSpec(view: RecordView, name: string, published: PublishedSpecs) {
  const path = specDocPath(name);
  const spec = readSpecDoc(view.doc(path)).doc;
  if (view.version(path) && (!spec || spec.name !== name || !supportsSpecLayout(spec.layout))) return;
  const joined = spec && spec.layout >= FIELDS_LAYOUT ? spec : undefined;
  const file = published(name);
  if (file === "deleted" && !spec) return "deleted";
  if (!file || file === "deleted") return joined && { joined: true, fields: joined, seed: { title: name } };
  if (!joined && parseFrontmatter(file.claude).kind === "invalid") return;
  return { joined: !!joined, fields: specFieldsFrom(file.claude, joined), seed: specCardSeed(file.claude, name, file.brief) };
}
