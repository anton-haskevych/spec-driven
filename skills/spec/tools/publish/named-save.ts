import { projectChanged } from "../core/command-change";
import type { Git } from "../core/git";
import { change } from "../hub/change";
import { inHub, read } from "../hub/open";
import { propose } from "./doc-proposal";
import { divergedIn } from "./publish";
import type { SendResult } from "./save";
import type { PushGate } from "./push";
import { RESOLVE_DOCS_STEP } from "./render";
import { openSave, type Save } from "./save-attempt";
import { publicationScope, requireValue } from "./save-scope";
import { reconcile, send } from "./save-send";
import type { CapturedDocs } from "./scoped-docs";
import { pinDefault } from "./snapshot";

export function conflictFor(owner: string): CapturedDocs | undefined {
  const row = requireValue(inHub(hub => read(hub, db => db.query<{ capture: string }, [string]>(
    "SELECT capture FROM doc_conflicts WHERE owner = ?").get(owner))));
  return row ? JSON.parse(row.capture) : undefined;
}

export function rememberConflict(owner: string, capture?: CapturedDocs) {
  requireValue(inHub(hub => change(hub, db => {
    if (capture) db.run("INSERT OR REPLACE INTO doc_conflicts VALUES (?, ?)", [owner, JSON.stringify(capture)]);
    else db.run("DELETE FROM doc_conflicts WHERE owner = ?", [owner]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  })));
}

class RetryDelivery extends Error {}

function publish(save: Save, capture: CapturedDocs) {
  const { git, scope: { main, spec } } = save;
  const owner = capture.requestId ?? publicationScope(git, main, "resolve-docs", spec).key;
  const outcome = reconcile(save);
  const prior = save.state.receipt;
  const covered = prior?.source === capture.source && capture.paths.every(path => prior.paths.includes(path));
  if (save.isForeign || outcome === "never arrived" || (save.state.accepted && !covered)) save.restart();
  if (!save.state.accepted) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const pinned = pinDefault(git, main);
      if (!pinned.ok) throw new RetryDelivery(pinned.reason);
      const tip = pinned.value;
      const result = propose(git, capture, tip);
      if (result.conflict) {
        rememberConflict(owner, capture);
        throw Error(divergedIn(result.conflict) + " — " + RESOLVE_DOCS_STEP);
      }
      const proposal = { step: "branch" as const, branch: main, expected: tip, commit: result.commit, paths: capture.paths, documents: capture };
      if (send(save, proposal, undefined) === "accepted") break;
    }
  }
  const receipt = save.state.receipt;
  if (!receipt) throw new RetryDelivery("cannot confirm delivery of the requested documents");
  rememberConflict(owner);
  save.finish();
  if (receipt.paths.length) projectChanged();
  return receipt.paths.length ? "Remote: published " + spec + " to " + main + " (" + receipt.landed.slice(0, 7) + "). Other local changes stayed here."
    : "No new documents to publish for " + spec + ".";
}

export function namedSave(git: Git, capture: CapturedDocs, gate: PushGate): SendResult {
  let kind: SendResult["kind"] = "stopped";
  let save: Save | undefined;
  let report: string, retry = false;
  try {
    const { main, spec } = capture.scope;
    save = openSave(git, main, "publish-docs", gate, spec, { adopts: true, capture });
    report = publish(save, capture);
    kind = "sent";
  } catch (error) {
    retry = error instanceof RetryDelivery || !!save?.state.pending;
    report = "publish-docs: " + (error instanceof Error ? error.message : "publication unavailable");
    if (save && !save.state.pending && !save.state.accepted) {
      try { save.finish(); } catch { report += " Preserve the original save."; }
    }
  } finally {
    save?.close();
  }
  return { kind, ...(retry && { retry }), report: [report, ...save?.state.warnings ?? []].join("\n") };
}
