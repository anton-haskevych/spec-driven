import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../../claims/remote-documents";
import { managedBoard, type ManagedBoardResult } from "../../commands/managed-board";
import { previewManagedPrSync, type PrEvidence, type PrSyncDeps, type PrSyncRequest } from "../../commands/managed-pr-sync";
import type { Git } from "../../core/git";
import { systemGitSeams, type GitSeams } from "../../core/git-seams";
import type { FileChange } from "../../core/land-on-ref";
import { NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { SPEC_NAME } from "../../launch/title";
import { prBranch, readPrDoc } from "../../plan/docs/pr-doc";
import { prDocPath, validateRecordDoc } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { BUCKETS } from "../../pr/checks/types";
import { statusChange } from "../../plan/pr-sync-send";
import { isPlainObject } from "../../record/document";
import { RECORD_REF } from "../../record/layout";
import { planWrites } from "../../record/plan-writes";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { isRecent } from "../../sessions/list";
import type { SessionDoc } from "../../sessions/session-doc";
import type { InstalledSelection } from "./installed-selection";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { bindBoardWriter, systemBoardWriter } from "./paired-board-writer";

export type PairedPrSync = PrSyncRequest & { generation: string; expectedTip: string; branch: string };
export type PrSyncScope = Omit<BoardScope, "operation" | "recovery"> & {
  operation: PairedPrSync;
  registration: SessionDoc;
  evidence: PrEvidence;
  main: string;
  prior: Record<string, unknown>;
  changes: FileChange[];
};
export interface PrSyncAuthority {
  readPr: PrSyncDeps["readPr"];
  authorize(scope: PrSyncScope): Promise<Result<true>>;
}

const invalid = { ok: false, reason: "exact PR target, independent observation and approval required" } as const;
const changed = { ok: false, reason: "PR evidence, board or registration changed, refresh before recording" } as const;

function valid(request: PairedPrSync) {
  const { action, spec, group, number, branch, headRefOid, generation, expectedTip } = request;
  return action === "pr-sync" && typeof spec === "string" && SPEC_NAME.test(spec)
    && typeof group === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(group) && branch === prBranch(spec, group)
    && Number.isSafeInteger(number) && number > 0 && typeof generation === "string" && !!generation.trim()
    && [headRefOid, expectedTip].every(sha => typeof sha === "string" && validClaimSha(sha))
    && isDeepStrictEqual(request, { action, spec, group, number, branch, headRefOid, generation, expectedTip });
}

function exactRefs(git: Git, scope: PrSyncScope) {
  const { operation: { expectedTip, branch, headRefOid }, evidence: { view }, main, registration } = scope;
  const checkout = git.out(["branch", "--show-current"]);
  if (!checkout.ok || !checkout.value || checkout.value !== registration.branch) return false;
  const ref = "refs/heads/" + branch;
  const remote = git.run(["ls-remote", "--symref", "origin", "HEAD", ref, RECORD_REF], NETWORK);
  const rows = remote.stdout.split("\n");
  const expected = ["ref: refs/heads/" + view.baseRefName + "\tHEAD", main + "\tHEAD", headRefOid + "\t" + ref,
    expectedTip + "\t" + RECORD_REF];
  return remote.code === 0 && !remote.stderr && rows.pop() === "" && isDeepStrictEqual(rows.sort(), expected.sort());
}

function approvedChanges(scope: PrSyncScope): GitSeams {
  const tip = { kind: "at", sha: scope.operation.expectedTip };
  return { recordPorts(git) {
    const ports = systemGitSeams.recordPorts(git);
    if (!ports) return;
    const { port } = ports;
    return { read: ports.read, port: {
      ...port,
      fetchTip() {
        const live = port.fetchTip();
        return isDeepStrictEqual(live, tip) ? live : { kind: "failed", reason: changed.reason };
      },
      commit(base, files, message) {
        if (!isDeepStrictEqual(base, tip) || !isDeepStrictEqual(files, scope.changes)) return changed;
        return port.commit(base, files, message);
      },
      push(commit, lease) {
        if (!isDeepStrictEqual(lease, tip) || !exactRefs(git, scope)) return { kind: "failed", reason: changed.reason };
        return port.push(commit, lease);
      },
    } };
  } };
}

async function prepare(input: InstalledSelection, request: PairedPrSync, readPr: PrSyncAuthority["readPr"], deps: PairedBoardDeps) {
  try {
    const operation = structuredClone(request);
    if (!valid(operation) || typeof readPr !== "function") return invalid;
    const writer = await bindBoardWriter(input, ["spec", "spec-babysit", "spec-execute", "spec-handoff", "spec-oversee-crew"], deps);
    if (!writer.ok) return writer;
    const { cwd, own, holder } = writer.scope;
    const { branch, expectedTip, ...sync } = operation;
    const { git } = writer;
    const port = gitRecordPort(git);
    const tip = port?.fetchTip();
    if (!port || tip?.kind !== "at" || tip.sha !== expectedTip) return changed;
    const current = openRecordView(port, tip);
    if (!current.ok) return current;
    const record = current.value;
    const prior = record.doc(prDocPath(sync.spec, sync.group));
    const doc = readPrDoc(prior).doc;
    if (!doc || !isPlainObject(prior) || "version" in prior || "schemaVersion" in prior) return changed;
    const facts = { ref: own, host: holder.host, who: holder.user, tree: treeFolder(git, cwd) };
    const now = writer.bound.now();
    const prepared = await previewManagedPrSync(git, sync, record, facts, now, readPr);
    if (!prepared.ok) return prepared;
    const { target, session, evidence, edit } = prepared.value;
    const { view } = evidence;
    if (!isRecent(session, now) || !isDeepStrictEqual(session.ref, own) || session.host !== holder.host
      || session.planVersion !== readWritablePlan(record, sync.spec)?.spec.planVersion
      || !Array.isArray(view.checks) || view.checks.some(row => !row.name?.trim() || !BUCKETS.includes(row.bucket))
      || new Set(view.checks.map(row => JSON.stringify([row.workflow, row.name]))).size !== view.checks.length
      || (view.state === "MERGED" && (!view.mergeCommit ||
        !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", view.mergeCommit, target.main]).ok))
      || (doc.state === "merged" && doc.number === sync.number &&
        ((doc.headRefOid && doc.headRefOid !== sync.headRefOid) || (doc.mergedSha && doc.mergedSha !== view.mergeCommit)))) return changed;
    const writes = planWrites(record, "ops" in edit ? edit.ops : [], validateRecordDoc);
    if (writes.kind !== "planned") return changed;
    const intended = { ...writer.scope, operation, main: target.main, registration: session, prior, evidence, changes: writes.changes };
    if (!exactRefs(git, intended)) return changed;
    return { ok: true, intended, writer, sync } as const;
  } catch { return changed; }
}

export async function previewPairedPrSync(input: InstalledSelection, request: PairedPrSync, readPr: PrSyncAuthority["readPr"],
  deps: PairedBoardDeps = systemBoardWriter): Promise<Result<PrSyncScope>> {
  const prepared = await prepare(input, request, readPr, deps);
  return prepared.ok ? { ok: true, value: prepared.intended } : prepared;
}

export async function runPairedPrSync(input: InstalledSelection, request: PairedPrSync, authority: PrSyncAuthority,
  deps: PairedBoardDeps = systemBoardWriter): Promise<ManagedBoardResult> {
  try {
    if (typeof authority?.readPr !== "function" || typeof authority.authorize !== "function") return invalid;
    const readPr = authority.readPr.bind(authority);
    const prepared = await prepare(input, request, readPr, deps);
    if (!prepared.ok) return prepared;
    const { intended, writer, sync } = prepared;
    const { git } = writer;
    const { cwd, evidence, operation: { branch } } = intended;
    const scope = structuredClone(intended);
    const approval = await authority.authorize(scope);
    if (approval?.ok !== true || approval.value !== true || !isDeepStrictEqual(scope, intended)) return invalid;
    return await managedBoard(cwd, sync, {
      ...writer.bound, seams: approvedChanges(intended),
      readPr(name) {
        if (name !== branch) return changed;
        const fresh = readPr(name);
        return fresh.ok && isDeepStrictEqual(fresh.value, evidence) && exactRefs(git, intended) ? fresh : changed;
      },
    });
  } catch {
    return { ok: false, reason: "cannot verify the paired PR observation, inspect the board before retrying" };
  }
}

export async function runPairedPrStatus(input: InstalledSelection, request: PairedPrSync,
  authority: PrSyncAuthority & { pending(): number | null },
  deps: PairedBoardDeps): Promise<ManagedBoardResult> {
  try {
    const readPr = authority.readPr.bind(authority);
    const prepared = await prepare(input, request, readPr, deps);
    if (!prepared.ok) return prepared;
    const { intended, writer, sync } = prepared;
    const { cwd, prior, own, evidence, operation: { expectedTip, branch, generation } } = intended;
    const change = statusChange(sync, prior, intended.changes);
    if (!change) return changed;
    const proposal = { request: sync, evidence, tip: expectedTip, ...change };
    return await managedBoard(cwd, { action: "pr-status", generation }, {
      ...writer.bound,
      readPr(name) {
        if (name !== branch) return changed;
        const fresh = readPr(name);
        return fresh.ok && exactRefs(writer.git, intended) ? fresh : changed;
      },
      prStatus: {
        proposal, pending: authority.pending,
        async authorize(scope) {
          if (!isDeepStrictEqual(scope, { ...proposal, cwd, own, prior })) return invalid;
          const copy = structuredClone(intended);
          const approval = await authority.authorize(copy);
          return isDeepStrictEqual(copy, intended) ? approval : invalid;
        },
      },
    });
  } catch { return changed; }
}
