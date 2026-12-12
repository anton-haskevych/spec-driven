import { expect, test } from "bun:test";
import { registration, type HandoffContext } from "../commands/handoff-recovery";
import { gitAt } from "../core/git";
import { blobVersion, serializeDoc } from "../record/document";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { sessionDocPath, type SessionDoc } from "../sessions/session-doc";
import { claimDeps, holder, target } from "./claims-managed-fixture";
import { sessionDoc } from "./record-factories";
import { claimant, claimDocument, otherCodexSource } from "./runtime-claim-factories";
import { strictRunner } from "./stub-runner";

const board = "a".repeat(40);
const branch = "feat/alpha";
const doc = sessionDoc({
  ref: claimant, who: holder.user, host: holder.host, tree: "repo", branch,
  spec: target.spec, lastWriteAt: "2026-09-01T00:00:00Z",
});

function context(value: SessionDoc): HandoffContext {
  const dir = "/repo";
  const text = serializeDoc(value);
  const blob = blobVersion(text);
  const runner = strictRunner([
    [["git", "remote", "get-url", "origin"], { stdout: "/origin" }],
    [["git", "--no-replace-objects", "symbolic-ref", "-q", "--no-recurse", RECORD_TRACKING_REF], { code: 1 }],
    [["git", "--no-replace-objects", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", RECORD_TRACKING_REF], {}],
    [["git", "--no-replace-objects", "fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags",
      "--no-recurse-submodules", "--no-auto-maintenance", "origin", RECORD_REF], {}],
    [["git", "--no-replace-objects", "ls-remote", "--refs", "--exit-code", "origin", RECORD_REF], { stdout: board + "\t" + RECORD_REF + "\n" }],
    [["git", "cat-file", "-t", board], { stdout: "commit" }],
    [["git", "--no-replace-objects", "update-ref", "--no-deref", RECORD_TRACKING_REF, board, ""], {}],
    [["git", "--no-replace-objects", "ls-tree", "-r", "-z", board], { stdout: "100644 blob " + blob + "\t" + sessionDocPath(claimant) + "\0" }],
    [["git", "--no-replace-objects", "cat-file", "blob", blob], { stdout: text }],
  ]);
  return {
    dir, git: gitAt(dir, runner), claims: claimDeps(dir, runner),
    request: {
      ...target, expected: { local: claimDocument({ branch }) }, head: "b".repeat(40),
      docs: "branch", plan: { kind: "files" }, defaultBranch: "main", note: "next",
    },
  };
}

test("only this execute registration is eligible, even at the same qualified board path", () => {
  expect(registration(context(doc), board)).toMatchObject({ ok: true, value: { registered: true } });
  const changes: Partial<SessionDoc>[] = [
    { ref: { ...claimant, source: otherCodexSource } }, { who: "another" }, { host: "another" },
    { tree: "other" }, { spec: "beta" }, { mode: "prep" }, { branch: "feat/beta" },
    { lastWriteAt: "2027-01-01T00:00:00Z" },
  ];
  for (const change of changes) expect(registration(context({ ...doc, ...change }), board).ok).toBeFalse();
});

test("an earlier absence or different tip cannot authorize a matching registration", () => {
  expect(registration(context(doc), null).ok).toBeFalse();
  expect(registration(context(doc), "c".repeat(40)).ok).toBeFalse();
});
