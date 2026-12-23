import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { type Git } from "../core/git";
import { preparePublication, sendPublication } from "../publish/managed-handoff";
import { SETTINGS_FILE } from "../playbook/settings";
import type { TestRepo, WorkingCopy } from "./git-repo";

const branch = "feat/alpha";
const folder = "docs/specs/alpha/";
const first = folder + "in-flight/phase-1.md";
const second = folder + "in-flight/phase-2.md";
const progress = folder + "progress.md";
const phase = folder + "phases/phase-1.md";
const initial = "Continue the phase two review.\n";

export function laterPhasePilot(repo: TestRepo, untouched = false, newPredecessorNote = false) {
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.write(folder + "CLAUDE.md", "---\nowner: spec-tests\n---\n");
  repo.write(progress, "- [ ] Phase 1 — First (phases/phase-1.md)\n- [ ] Phase 2 — Second (phases/phase-2.md)\n");
  repo.write(phase, "# First\n\n## Deliverables\n- [ ] Verify the work\n");
  repo.write(folder + "phases/phase-2.md", "---\nneeds: [1]\n---\n# Second\n\n## Deliverables\n- [ ] Continue review\n");
  if (!newPredecessorNote) repo.write(first, "Phase one is in progress.\n");
  if (!untouched) repo.write(second, initial);
  repo.commitAll("publish the two dependent phases");
  repo.git("push", "-q", "origin", "main");
  repo.git("switch", "-q", "-c", branch);
  repo.write("src/one.ts", "export const first = true;\n");
  repo.commitAll("phase one work");
  repo.git("push", "-q", "origin", branch);
  const pilot = repo.clone("pilot");
  pilot.git("switch", "-q", "--track", "origin/" + branch);
  return { pilot, branch, qa: realpathSync(repo.root) };
}

export function publishPredecessor(pilot: WorkingCopy, git: Git, note: string, ambiguous = false) {
  pilot.write(phase, pilot.git("show", "HEAD:" + phase).replace("[ ] Verify the work", "[x] Verify the work — src/one.ts") + "\n");
  pilot.write(progress, pilot.git("show", "HEAD:" + progress).replace("[ ] Phase 1", "[x] Phase 1") + "\n");
  pilot.commitAll("complete phase one");
  pilot.write(first, note);
  if (ambiguous) pilot.write("src/unapproved.ts", "mixed work\n");
  pilot.commitAll("phase 1 note");
  const start = pilot.git("rev-parse", "HEAD");
  const publish = preparePublication(git, { defaultBranch: "main", spec: "alpha", specDir: folder,
    board: true, docs: "main", handoffFiles: [phase, progress, first] });
  if (!publish.ok || !publish.value.publish) throw Error("missing publication");
  const main = publish.value.publish;
  expect(sendPublication(git, { branch, defaultBranch: "main" }, start, publish.value).ok).toBeTrue();
  return { start, main };
}


