import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import type { ManagedBoardDeps } from "../commands/managed-board";
import { gitAt } from "../core/git";
import { blobVersion, serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { claimPath, observations, target } from "./claims-managed-fixture";
import { fakeCheckout } from "./command-deps";
import { seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant, claimDocument, claudeSource } from "./runtime-claim-factories";
import { withSettings, type Tree } from "./tree";

const generation = crypto.randomUUID();
const host = hostname();
export const holder = { host, user: "spec-tests" };
const url = "https://fixture.invalid/repo";
const ref = claimRef(target.spec, target.phase);
const sha = "b".repeat(40);
const head = "a".repeat(40);
export const phase = phaseDoc({ code: false });
const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
export const floor = ".git/spec-board/writer-floor.json";
export const now = () => new Date("2026-12-11T12:00:00Z");
export function progressFixture(tree: Tree) {
  withSettings(tree);
  const dir = realpathSync(tree.root);
  const claim = claimDocument({ workspace: dir, branch: "main" });
  const document = { ...claim, record: { ...claim.record, holder, claimGeneration: crypto.randomUUID() } };
  const remote = { document, holder, sha };
  const checkout = fakeCheckout({ commonDir: join(dir, ".git"), branch: "main", head, answers: [
    [["git", "remote", "get-url", "--all", "origin"], { stdout: url }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: url }],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + dir + "\0HEAD " + head + "\0branch refs/heads/main\0\0" }],
    [["git", "ls-remote", "--refs", "--", url, ref], { stdout: sha + "\t" + ref }],
    [["git", "--no-replace-objects", "cat-file", "commit", sha], { stdout: "tree x\n\n" + JSON.stringify(document.record) }],
    [["git", "ls-remote", "--refs", "origin", "refs/heads/main"], { stdout: head + "\trefs/heads/main" }],
  ] });
  const origin = claimOriginKey(gitAt(dir, checkout.runner));
  if (!origin.ok) throw Error(origin.reason);
  const originKey = origin.value;
  const local = { ...claim, record: { ...document.record, originClaimSha: sha, originKey } };
  const expected = { local, remote, originKey };
  tree.write(claimPath, JSON.stringify(local.record));
  const installations = [{ source: claudeSource, candidate: { ...candidate, root: "/other-package" } }, { source: claimant.source, candidate }];
  tree.write(floor, JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const observed = { ...observations(dir), documents: [local], remoteDocuments: [remote] };
  observed.snapshot.coverage = installations.map(({ source }) => ({ state: "complete", source }));
  const deps: ManagedBoardDeps = {
    ...checkout, installations, own: claimant, now, holder, env: { CODEX_THREAD_ID: claimant.id },
    inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
    read: async () => ({ ok: true, value: observed }),
    refreshSessions: async () => ({ ok: true, value: observed.snapshot }),
  };
  const { record } = checkout;
  seedRecord(record, joinedDocs("alpha", [phase], { layout: RECORD_LAYOUT }));
  const base = { ...target, expected, generation, phaseVersion: blobVersion(serializeDoc(phase)) };
  const note = { ...base, action: "note", note: "Next steps" } as const;
  const tick = { ...base, action: "tick", task: "1.1", evidence: "2026-12-11" } as const;
  return { deps, dir, record, note, tick, observed, base };
}
