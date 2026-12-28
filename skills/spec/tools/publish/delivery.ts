import { dirname } from "node:path";
import { existsSync } from "node:fs";
import { gitAt } from "../core/git";
import { processGone, processHolder } from "../core/pid-file";
import type { Runner } from "../core/run";
import { bookkeeping, change } from "../hub/change";
import { isHeld, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { pushGate } from "../plan/push-gate";
import { tidyLater } from "../plan/tidy-later";
import { loadSettings } from "../playbook/settings";
import { jobsIn, type DocumentSave } from "./doc-queue";
import { pins, pinProposal } from "./doc-pins";
import { namedSave } from "./named-save";
import { checkDestination, requireValue } from "./save-scope";

const overlaps = (a: DocumentSave, b: DocumentSave) => a.capture.scope.main === b.capture.scope.main && a.capture.paths.some(path => b.capture.paths.includes(path));

export function deliverDocuments(hub: Hub, project: string, runner: Runner) {
  const lease = requireValue(bookkeeping.takeLease(hub, "documents " + project, processHolder(process.pid), Date.now(), 1800000, processGone));
  if (!lease) return false;
  try {
    const tried = new Set<string>();
    for (;;) {
      const jobs = requireValue(read(hub, db => jobsIn(db, project)));
      const next = jobs.find((job, i) => !job.held && !tried.has(job.id) && (job.landed || !jobs.slice(0, i).some(other => !other.landed && overlaps(other, job))));
      if (!next) return jobs.some(job => !job.held && tried.has(job.id));
      tried.add(next.id);
      if (!requireValue(bookkeeping.renewLease(hub, lease, Date.now(), 1800000))) return false;
      if (!next.landed) deliver(hub, lease, next, runner);
      const ready = requireValue(read(hub, db => jobsIn(db, project).find(row => row.id === next.id && row.landed)));
      if (ready) {
        try {
          clean(hub, ready, runner);
        } catch (error) {
          requireValue(
            change(hub, db => ({ ok: true, events: "bookkeeping", value: db.run("UPDATE document_saves SET reason=? WHERE id=?", [String(error), ready.id]) })),
          );
        }
      }
    }
  } finally {
    bookkeeping.giveBackLease(hub, lease);
  }
}

function checkout({ capture: { scope } }: DocumentSave) {
  return existsSync(scope.top) ? scope.top : dirname(scope.common);
}

function deliver(hub: Hub, lease: Lease, job: DocumentSave, runner: Runner) {
  const { id, capture } = job;
  const root = checkout(job),
    git = gitAt(root, runner);
  let reason: string,
    held = true;
  try {
    checkDestination(git, capture.scope);
    if (loadSettings(root, runner).docs !== "main") throw Error("document publication policy changed");
    pins(git, id, capture, "verify");
    const sent = namedSave(git, capture, pushGate(root, { runner }));
    if (sent.kind === "sent") return;
    reason = sent.report;
    held = !sent.retry;
  } catch (error) {
    reason = String(error);
  }
  requireValue(
    change(hub, db => {
      if (!isHeld(db, lease)) return { ok: false, reason: "document sender replaced" };
      db.run("UPDATE document_saves SET reason=?, held=? WHERE id=? AND landed IS NULL", [reason, Number(held), id]);
      return { ok: true, value: undefined, events: "bookkeeping" };
    }),
  );
}

function clean(hub: Hub, job: DocumentSave, runner: Runner) {
  const { id, capture, spec, project } = job;
  const root = checkout(job),
    git = gitAt(root, runner);
  checkDestination(git, capture.scope);
  if (job.cleanup === "tidy") {
    const waiting = requireValue(
      read(
        hub,
        db =>
          jobsIn(db, project, spec).some(row => !row.landed) ||
          db.query("SELECT 1 FROM document_starts WHERE project=? AND spec=? AND result IS NULL").get(project, spec),
      ),
    );
    if (waiting) return;
    tidyLater(root, spec, runner);
  }
  pinProposal(git, id);
  pins(git, id, capture, "delete");
  requireValue(
    change(hub, db => {
      db.run("UPDATE document_saves SET cleanup=NULL WHERE id=? AND cleanup=?", [id, job.cleanup]);
      db.run("DELETE FROM doc_conflicts WHERE owner=?", [id]);
      return { ok: true, value: undefined, events: "bookkeeping" };
    }),
  );
}
