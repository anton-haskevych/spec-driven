import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { CLAIM_REFS } from "../claims/remote-payload";
import { BASE_LAYOUT } from "../mainline/base-cache";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { viewOf } from "./fake-record";
import { resultFixture } from "./managed-review-result-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { gitStub } from "./stub-runner";
import { JOINED_STUB, type Tree } from "./tree";

export async function managedResult(tree: Tree & { reviewRoot?: string }, joined = false, stage: "plan" | "published" = "published", commands = false) {
  const cwd = realpathSync(tree.root);
  tree.write(".git/HEAD", "ref: refs/heads/main");
  tree.write(".claude/agents/integration-architect.md", "Check totals.");
  const files = {
    "CLAUDE.md": "# Checkout",
    "progress.md": joined ? JOINED_STUB : "- [ ] Phase 1 — Total → phases/phase-1.md\n",
    "phases/phase-1.md": "## Deliverables\n- [ ] Work\n",
  };
  tree.spec("checkout", files);
  const head = "a".repeat(40);
  const sha = "b".repeat(40);
  const blob = "c".repeat(40);
  const url = { stdout: "https://fixture.test/review.git\n" };
  const branch = "refs/heads/main";
  const tip = (id: string) => "ref: " + branch + "\tHEAD\n" + id + "\tHEAD\n" + id + "\t" + branch + "\n";
  const listed = { stdout: tip(head) };
  const checkout = { stdout: head };
  const record = { stdout: "" };
  const diff = { stdout: "" };
  const blobs = { stdout: "" };
  const paths = [...Object.keys(files), "reviews/2026-12-11-checkout.md"].map(file => "docs/specs/checkout/" + file);
  const runner = gitStub({ commonDir: join(cwd, ".git"), branch: "main", head: sha, answers: [
    [["git", "remote", "get-url", "--all", "origin"], url],
    [["git", "remote", "get-url", "--push", "--all", "origin"], url],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "rev-parse", "--verify", "HEAD"], checkout],
    [["git", "symbolic-ref", "-q", "HEAD"], { stdout: branch }],
    [["git", "check-ref-format", branch], {}],
    [["git", "ls-tree", head, "--", SETTINGS_FILE], { stdout: joined ? "settings" : "" }],
    [["git", "show", head + ":" + SETTINGS_FILE], { stdout: "---\ndocs: branch\nboard:\n  record: on\n---\n" }],
    [["git", "--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", "--full-tree", head, "--", ...paths.slice(0, -1)], blobs],
    [["git", "--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", "--full-tree", sha, "--", ...paths], blobs],
    [["git", "ls-remote", "--symref", "origin", "HEAD", branch, RECORD_REF, CLAIM_REFS + "/checkout/*"], listed],
    [["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "ls-files", "--cached", "-v", "-z"], { stdout: "H file\0" }],
    [["git", "--no-optional-locks", "status", "--porcelain", "--untracked-files=all"], {}],
    [["git", "rev-list", "--parents", "-1", sha], { stdout: sha + " " + head }],
    [["git", "diff", "--no-renames", "--raw", "--no-abbrev", "-z", head, sha, "--"], diff],
    [["git", "cat-file", "blob", blob], record],
  ] });
  function addBlob(text: string, path: string) {
    const id = createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0" + text).digest("hex");
    blobs.stdout += "100644 blob " + id + "\t" + path + "\0";
  }
  for (const [i, text] of Object.values(files).entries()) {
    tree.write(".git/spec-board/base/" + head + "." + BASE_LAYOUT + "/" + paths[i], text);
    addBlob(text, paths[i]!);
  }
  const recordHead = "d".repeat(40);
  const view = viewOf(joinedDocs("checkout", [phaseDoc()], { planVersion: 7 }), { kind: "at", sha: recordHead });
  const plans = joined ? planSourceOf({ kind: "read", live: true, view }) : undefined;
  const recordLine = joined ? recordHead + "\t" + RECORD_REF + "\n" : "";
  listed.stdout += recordLine;
  const f = await resultFixture(cwd, runner, head, { plans, commands, root: tree.reviewRoot });
  if (stage === "published") {
    listed.stdout = tip(sha) + recordLine;
    checkout.stdout = sha;
    tree.write("docs/specs/checkout/" + f.record.path, f.record.text);
    addBlob(f.record.text, paths.at(-1)!);
    record.stdout = f.record.text;
    diff.stdout = ":000000 100644 " + "0".repeat(40) + " " + blob + " A\0docs/specs/checkout/" + f.record.path + "\0";
  }
  return { ...f, runner, listed, diff, recordBlob: record };
}
