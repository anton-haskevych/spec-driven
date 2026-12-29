import { createHash } from "node:crypto";
import { isPlainObject } from "../../record/document";
import type { RecordView } from "../../record/view";
import type { UnsentChange } from "../../record/unsent";
import { withUnsent } from "../../record/with-unsent";
import { planning } from "../intents";
import { aboutOf } from "../../questions/question-doc";
import type { Revision } from "./preview";

export function stable(value: unknown) {
  return JSON.stringify(value, (_, item: unknown) => isPlainObject(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}

function authority({ spec, draft, destination, affected, sources, dependencies, publication, outputs }: Record<string, unknown>) {
  return { spec, draft, destination, affected, sources, dependencies, publication, outputs };
}

export function revisionKey(preview: Record<string, unknown>) {
  const text = preview.dependencies === undefined ? JSON.stringify(preview) : stable({ base: preview.base, ...authority(preview) });
  return createHash("sha256").update(text).digest("hex");
}

export function verify(revision: Revision, preview: Record<string, unknown>) {
  const current = revision.preview;
  if (stable(authority(current)) !== stable(authority(preview))) throw Error("Reviewed inputs changed");
  if (current.warnings.length) throw Error(current.warnings.join(", "));
}

export function pendingView(view: RecordView, pending: readonly UnsentChange[], revision: Revision) {
  const applied = new Set<number>();
  const visible = withUnsent(view, pending, planning.planners, planning.validate, change => applied.add(change.id));
  for (const { id, args } of pending) {
    if (applied.has(id) || !isPlainObject(args)) continue;
    const about = typeof args.about === "string" ? aboutOf(args.about) : undefined;
    const spec = about?.spec ?? args.spec;
    const phase = about?.phase ?? args.phase;
    if (revision.inputs.some(i => i.folder.name === spec) && (!phase ||
      revision.preview.affected.some(a => a.spec === spec && a.phase === phase))) throw Error("Pending local change #" + id);
  }
  return visible;
}
