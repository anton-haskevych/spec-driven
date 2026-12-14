import { expect } from "bun:test";
import { realpathSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { consumePredecessor, publishedStart } from "../commands/published-start";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { preparePublication, sendPublication } from "../publish/managed-handoff";
import { prepareSync } from "../publish/managed-sync";
import type { TestRepo } from "./git-repo";
import { laterPhasePilot } from "./installed-later-phase";
import { claimDocument } from "./runtime-claim-factories";

const folder = "docs/specs/alpha/";
const prior = folder + "in-flight/phase-1.md";
const missing = folder + "in-flight/phase-2.md";
const phase = folder + "phases/phase-1.md";
const progress = folder + "progress.md";
const note = "Phase one published.\n";

export function checkPublishedStart(repo: TestRepo, runner: Runner, change: "normal" | "added" | "deleted" | "reverted" | "ambiguous" | "progress" | "group") {
  if (change === "progress") {
    repo.write(progress, "- [x] Phase 2 — Second (phases/phase-2.md)\n");
    repo.commitAll("earlier completion evidence");
  }
  const { pilot, branch } = laterPhasePilot(repo, true, change === "added");
  const cwd = realpathSync(pilot.dir);
  const git = gitAt(cwd, runner);
  const own = { source: LOCAL_CODEX, id: "next-owner" };
  const before = pilot.git("rev-parse", "origin/main");
  if (change === "deleted" || change === "group") {
    const path = change === "group" ? folder + "in-flight/pr-default.md" : missing;
    pilot.write(path, "Earlier work.\n");
    pilot.commitAll("old note");
    unlinkSync(join(cwd, path));
    pilot.commitAll("remove the old note");
  }
  if (change === "reverted") {
    const target = folder + "phases/phase-2.md";
    pilot.write(target, "Earlier task evidence.\n");
    pilot.commitAll("change the next phase");
    pilot.git("revert", "--no-edit", "HEAD");
  }
  pilot.write(phase, pilot.git("show", "HEAD:" + phase).replace("[ ] Verify the work", "[x] Verify the work — src/one.ts") + "\n");
  pilot.write(progress, pilot.git("show", "HEAD:" + progress).replace("[ ] Phase 1", "[x] Phase 1") + "\n");
  pilot.commitAll("complete predecessor");
  pilot.write(prior, note);
  if (change === "ambiguous") pilot.write("src/unapproved.ts", "mixed work\n");
  pilot.commitAll("handoff");
  const start = pilot.git("rev-parse", "HEAD");
  const publish = preparePublication(git, { defaultBranch: "main", spec: "alpha", specDir: folder,
    board: true, docs: "main", handoffFiles: [phase, progress, prior] });
  if (!publish.ok || !publish.value.publish) throw Error("missing publication");
  const main = publish.value.publish;
  expect(sendPublication(git, { branch, defaultBranch: "main" }, start, publish.value).ok).toBeTrue();
  const target = { spec: "alpha", phase: "2", docs: "main", branch, defaultBranch: "main", head: start, fresh: true } as const;
  const state = loadSpecStateFromFiles({ name: "alpha", dir: join(cwd, folder).replace(/\/$/, "") });
  const check = (head = start, tip = main) => publishedStart(git, cwd, { ...target, head }, own, tip, state, state);
  if (change !== "normal" && change !== "added") {
    expect(check()).toBeUndefined();
    return;
  }
  const ready = check();
  expect(ready).toMatchObject({ proof: { phase: "1", note }, synced: false });
  if (!ready) throw Error("missing completion");
  const request = { ...target, main, expected: { local: claimDocument({ ref: own, phase: "2", workspace: cwd, branch }) },
    plan: { kind: "files" }, note: null } as const;
  expect(consumePredecessor(structuredClone(ready.proof), cwd, own, request)).toBeFalse();
  expect(consumePredecessor(ready.proof, cwd, { ...own, id: "other" }, request)).toBeFalse();
  expect(consumePredecessor(ready.proof, cwd, own, request)).toBeFalse();
  const usable = check();
  if (!usable) throw Error("missing renewed proof");
  expect(consumePredecessor(usable.proof, cwd, own, request)).toBeTrue();
  expect(consumePredecessor(usable.proof, cwd, own, request)).toBeFalse();
  const independent = structuredClone(state);
  independent.phases[1]!.edges.needs = [];
  expect(publishedStart(git, cwd, target, own, main, independent, independent)).toBeUndefined();
  expect(check(start, before)).toBeUndefined();
  const synced = prepareSync(git, { ...target, main, expected: {}, plan: { kind: "files" }, note: null }, folder);
  if (!synced.ok) throw Error(synced.reason);
  expect(check(synced.value)).toMatchObject({ proof: { phase: "1", note }, synced: true });
  const extra = pilot.git("commit-tree", start + "^{tree}", "-p", start, "-m", "extra commit");
  expect(check(extra)).toBeUndefined();
  pilot.write(missing, "unpublished");
  expect(check()).toBeUndefined();
}
