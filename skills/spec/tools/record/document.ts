import { createHash } from "node:crypto";
import { isRecord } from "../core/frontmatter";

export { isRecord as isPlainObject };
export { parseJson as parseDoc } from "../core/json";

export function serializeDoc(doc: unknown): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

// git's blob id, so a planner knows a document's next version without asking git.
export function blobVersion(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

// RFC 7386: null removes a field, objects merge, anything else (arrays included) replaces.
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isRecord(patch)) return patch;
  const merged: Record<string, unknown> = isRecord(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete merged[key];
    else merged[key] = mergePatch(merged[key], value);
  }
  return merged;
}
