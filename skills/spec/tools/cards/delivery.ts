import { isoTimestamp } from "../core/schedule";
import type { FileChange } from "../core/land-on-ref";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { FIELDS_LAYOUT, supportsSpecLayout } from "../record/layout";
import type { GroupPorts } from "../record/next-group";
import { planWrites } from "../record/plan-writes";
import { viewWith } from "../record/view";
import { CARD_COMMAND, readCardIntent } from "./intents";
import { findCard } from "./plans";
import { missingSpecCards, openTargets, specCard } from "./spec-card";

export const completeCoverage: NonNullable<GroupPorts["complete"]> = (change, before, after) => {
  const intent = change.command === CARD_COMMAND && readCardIntent(change.args);
  if (!intent || !(intent.action === "close" || (intent.action === "cover" && intent.remove.length))) return;
  const original = findCard(before, intent.id);
  if (typeof original === "string") return;
  const affected = new Map(openTargets(original).map(name => [name, {}]));
  const at = isoTimestamp(new Date(change.madeAt));
  const changes: FileChange[] = [];
  for (const name of missingSpecCards(after, affected)) {
    const spec = readSpecDoc(after.doc(specDocPath(name))).doc;
    if (!spec || spec.name !== name || spec.layout < FIELDS_LAYOUT || !supportsSpecLayout(spec.layout))
      return { wait: `Waiting for published status of ${name}` };
    const made = specCard(after, name, { title: name }, at, spec);
    if (!made) continue;
    if ("refused" in made) return { wait: made.refused };
    const pair = planWrites(after, made.ops, validateRecordDoc);
    if (pair.kind !== "planned") return { wait: `Cannot add a replacement for ${name}` };
    changes.push(...pair.changes);
    after = viewWith(after, pair.changes);
  }
  return { changes };
};
