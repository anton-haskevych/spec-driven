import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { parseFrontmatter, stringField } from "../core/frontmatter";
import { readSpecMeta, type FocusBand, type ShipMode, type SpecMeta } from "../core/spec-meta";
import type { SpecBranch } from "../plan/docs/spec-doc";
import { parseRelations, type Relation } from "./relations";

// The fields an upgraded spec keeps on the record instead of in CLAUDE.md.
export interface RecordFields {
  status?: string;
  owner?: string;
  focus?: FocusBand;
  ship?: ShipMode;
  specBranch?: SpecBranch;
}

export interface SpecFields {
  status?: string;
  // Record only: a CLAUDE.md never turns spec-branch mode on.
  specBranch?: SpecBranch;
  meta: SpecMeta;
  relations: Relation[];
  // The first H1 of CLAUDE.md.
  title?: string;
}

const H1 = /^#[ \t]+(.+?)\s*$/m;

// The one reader of a spec's fields in either home: with `fromRecord`, the record is the home of its four
// fields, set or not; everything else comes from CLAUDE.md.
export function readSpecFields(specDir: string, fromRecord?: RecordFields): SpecFields {
  return specFieldsFrom(readTextIfExists(join(specDir, "CLAUDE.md")) ?? "", fromRecord);
}

export function specFieldsFrom(text: string, fromRecord?: RecordFields): SpecFields {
  const parsed = parseFrontmatter(text);
  const data = parsed.kind === "ok" ? parsed.data : {};
  const title = parsed.kind === "ok" ? H1.exec(parsed.body)?.[1] : undefined;
  const fileMeta = readSpecMeta(data);
  const meta = fromRecord ? recordMeta(fileMeta, fromRecord) : fileMeta;
  const status = fromRecord ? fromRecord.status : stringField(data, "status");
  const specBranch = fromRecord?.specBranch;
  return { ...(status ? { status } : {}), ...(specBranch ? { specBranch } : {}), meta, relations: parseRelations(data), ...(title ? { title } : {}) };
}

function recordMeta({ focus: _focus, owner: _owner, ownerInvalid: _invalid, ship: _ship, ...rest }: SpecMeta, record: RecordFields): SpecMeta {
  return { ...rest, ...(record.focus ? { focus: record.focus } : {}), ...(record.owner ? { owner: record.owner } : {}), ...(record.ship ? { ship: record.ship } : {}) };
}

export function standingShip(own: ShipMode | undefined, fallback: ShipMode | undefined): { mode: ShipMode; from: "spec" | "settings" } | undefined {
  if (own) return { mode: own, from: "spec" };
  return fallback && { mode: fallback, from: "settings" };
}
