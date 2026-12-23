import { expect } from "bun:test";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { joinedDocs, phaseDoc } from "./record-factories";
import { joinedFiles } from "./tree";


export function joinedFixture(repo: TestRepo, runner: Runner, withNext = false, tasks?: ReturnType<typeof phaseDoc>["tasks"],
  docsPolicy: "main" | "branch" = "main") {
  const phase = phaseDoc({ ...(tasks && { tasks }), handoff: { note: "Previous.\n", by: "peer", at: "2026-11-11T21:00:00Z" } });
  const phases = withNext ? [phase, phaseDoc({ id: "2", needs: ["1"] })] : [phase];
  joinedFiles(repo, phases);
  repo.write(SETTINGS_FILE, "---\ndocs: " + docsPolicy + "\nboard:\n  record: on\n---\n");
  repo.commitAll("joined phase");
  repo.git("push", "-q", "origin", "main");
  const branch = "feat/alpha";
  repo.git("checkout", "-q", "-b", branch);
  repo.git("push", "-q", "origin", branch);
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing origin");
  const docs = joinedDocs(target.spec, phases, { layout: RECORD_LAYOUT });
  const files = Object.entries(docs).map(([path, data]) => ({ path, text: serializeDoc(data) }));
  const commit = port.commit({ kind: "absent" }, files, "join");
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
  return { shared: true, generation: crypto.randomUUID(),
    target: { ...target, branch, head: repo.git("rev-parse", "HEAD"), docs: "main", defaultBranch: "main" } } as const;
}

