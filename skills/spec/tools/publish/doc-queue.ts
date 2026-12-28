import type { Database } from "bun:sqlite";
import { releaseOf } from "../claims/claim-row";
import { claimsIn } from "../claims/claim-store";
import { claimOriginKey } from "../claims/managed-store";
import { gitCommonDir, type Git } from "../core/git";
import { DOCUMENT_WRITER } from "../hub/document-tables";
import { change, stopsOlder } from "../hub/change";
import { holding } from "../hub/lease";
import { inHub, read } from "../hub/open";
import { writeMeta } from "../hub/schema";
import { projectOf } from "../hub/project-id";
import { isUnfinished } from "./publications";
import { pins } from "./doc-pins";
import type { DocumentDelta } from "./doc-receipts";
import { changedPaths, checkDestination, requireValue } from "./save-scope";
import type { CapturedDocs } from "./scoped-docs";

export interface DocumentSave {
  id: string;
  project: string;
  spec: string;
  session: string;
  capture: CapturedDocs;
  held: number;
  reason: string | null;
  landed: string | null;
  cleanup: string | null;
}

export function jobsIn(db: Database, project: string, spec?: string) {
  return db
    .query<Omit<DocumentSave, "capture"> & { capture: string }, [string, string | null]>(
      `SELECT * FROM document_saves WHERE project=? AND (?2 IS NULL OR spec=?2) AND (landed IS NULL OR cleanup IS NOT NULL) ORDER BY seq`,
    )
    .all(project, spec ?? null)
    .map(row => ({ ...row, capture: JSON.parse(row.capture) as CapturedDocs }));
}

export function documentNotice(project: string, spec: string) {
  const lines = inHub(hub =>
    read(hub, db => {
      const saves = jobsIn(db, project, spec).filter(job => !job.landed);
      const starts = db
        .query<{ reason: string | null }, [string, string]>("SELECT reason FROM document_starts WHERE project=? AND spec=? AND result IS NULL")
        .all(project, spec);
      return [
        ...saves.map(job =>
          job.held
            ? spec + " publication held for the author: " + job.reason
            : spec + (job.reason ? " · checking delivery. No action needed." : " · saved here. Publishing continues."),
        ),
        ...starts.map(row => spec + " · requested start pending: " + (row.reason ?? "waiting for publication")),
      ];
    }),
  );
  return lines.ok ? lines.value : [lines.reason];
}

export function tidyAfterPublication(ids: string[]) {
  return requireValue(
    inHub(hub =>
      change(hub, db => {
        const last = ids.at(-1)!;
        const updated = db.run("UPDATE document_saves SET cleanup='tidy' WHERE id=? AND landed IS NULL", [last]);
        return { ok: true, events: "bookkeeping", value: !!updated.changes };
      }),
    ),
  );
}

export function heldConflict(scope: CapturedDocs["scope"]) {
  const saved = requireValue(
    inHub(hub =>
      read(hub, db =>
        db
          .query<{ capture: string }, [string, string]>(
            `SELECT document_saves.capture FROM document_saves JOIN doc_conflicts ON owner=id
      WHERE common_dir=? AND spec=? AND landed IS NULL ORDER BY seq LIMIT 1`,
          )
          .get(scope.common, scope.spec!),
      ),
    ),
  );
  return saved ? (JSON.parse(saved.capture) as CapturedDocs) : undefined;
}

export function pendingFor(git: Git, branch: string, owns: (path: string) => boolean) {
  const common = requireValue(gitCommonDir(git));
  const rows = requireValue(
    inHub(hub =>
      read(hub, db =>
        db
          .query<{ id: string; capture: string; held: number; reason: string | null }, [string]>(
            "SELECT id,capture,held,reason FROM document_saves WHERE common_dir=? AND landed IS NULL ORDER BY seq",
          )
          .all(common),
      ),
    ),
  )
    .map(row => ({ ...row, capture: JSON.parse(row.capture) as CapturedDocs }))
    .filter(({ capture }) => capture.scope.main === branch && capture.paths.some(owns));
  if (rows.length) {
    const origin = requireValue(claimOriginKey(git));
    for (const { id, capture } of rows) {
      if (capture.scope.origin !== origin) throw Error("saved document destination changed");
      pins(git, id, capture, "verify");
    }
  }
  return rows;
}

export function afterQueued(git: Git, delta: DocumentDelta, rows: ReturnType<typeof pendingFor>, owns: (path: string) => boolean) {
  const paths = new Set(delta.paths),
    bases = { ...delta.bases };
  for (const { capture } of rows) {
    const from = capture.source;
    if (from !== delta.source && git.run(["--no-replace-objects", "merge-base", "--is-ancestor", from, delta.source]).code !== 0)
      throw Error("a previous document save is from another history");
    const changed = new Set(from === delta.source ? [] : changedPaths(git, from, delta.source));
    for (const path of capture.paths.filter(owns)) {
      bases[path] = from;
      if (changed.has(path)) paths.add(path);
      else paths.delete(path);
    }
  }
  return { ...delta, paths: [...paths], bases };
}

export function queueDocuments(git: Git, capture: CapturedDocs, session: string) {
  const {
    scope: { common, spec, main },
    folder,
    also,
  } = capture;
  if (!spec || !session) throw Error("cannot identify document owner");
  checkDestination(git, capture.scope);
  const project = projectOf(requireValue(git.out(["remote", "get-url", "origin"])), common).id;
  const owns = (path: string) => path.startsWith(folder) || also.includes(path);
  const previous = pendingFor(git, main, owns);
  const delta = afterQueued(git, capture, previous, owns);
  const held = previous.find(row => row.held);
  if (!delta.paths.length && previous.length) return { project, held: held?.reason, empty: false };
  if (!delta.paths.length && !isUnfinished({ commonDir: common, branch: main })) return { project, empty: true };
  const id = crypto.randomUUID(),
    saved = { ...capture, ...delta, requestId: id };
  pins(git, id, saved, "create");
  const accepted = inHub(hub =>
    change(hub, db => {
      const owned = claimsIn(db, project).filter(c => c.spec === spec && c.session === session);
      if (owned.some(c => holding(db, releaseOf(c), Date.now()))) return { ok: false, reason: "claim return in progress" };
      if (stopsOlder(db, DOCUMENT_WRITER)) writeMeta(db, "min_writer", String(DOCUMENT_WRITER));
      db.run("INSERT INTO document_saves(id,project,common_dir,spec,session,capture) VALUES (?,?,?,?,?,?)", [
        id,
        project,
        common,
        spec,
        session,
        JSON.stringify(saved),
      ]);
      return { ok: true, value: undefined, events: "bookkeeping" };
    }),
  );
  if (!accepted.ok) {
    pins(git, id, saved, "delete");
    throw Error(accepted.reason);
  }
  return { project, held: held?.reason, empty: false };
}
