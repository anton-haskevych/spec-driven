import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { notOpenedPrDoc, prBranch } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import type { TestRepo } from "./git-repo";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles } from "./tree";

const spec = "alpha";

export function seedParallel(repo: TestRepo, runner: Runner, native = false, progress = false) {
  const rows = ["A", "B"].map((pr, i) => phaseDoc({ ...(!native || i ? { pr } : {}), id: String(i + 1), needs: [],
    ...(progress && { tasks: [task({ id: (i + 1) + ".1", text: "Verify source " + pr }),
      task({ id: (i + 1) + ".2", text: "Continue phase " + pr })] }),
    handoff: { note: "Continue " + pr + ".\n", by: "peer", at: "2026-11-11T21:00:00Z" } }));
  joinedFiles(repo, rows);
  if (progress) {
    repo.write("src/alpha.ts", "export const alpha = 1;\n");
    repo.write("src/beta.ts", "export const beta = 2;\n");
  }
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.commitAll("independent phases");
  const groups = [native ? "default" : "A", "B"];
  repo.git("push", "-q", "origin", "main", ...groups.map(group => "HEAD:refs/heads/" + prBranch(spec, group)));
  const metadata = progress ? { [META_PATH]: { layout: RECORD_LAYOUT } } : {};
  const fields = progress ? { joinedFrom: repo.git("rev-parse", "HEAD") } : {};
  const docs = { ...metadata, ...joinedDocs(spec, rows, { layout: RECORD_LAYOUT, ...fields }), ...Object.fromEntries(
    groups.map(group => [prDocPath(spec, group), notOpenedPrDoc(spec, group)])) };
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing record");
  const commit = port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "join both phases");
  if (!commit.ok || port.push(commit.value, { kind: "absent" }).kind !== "pushed") throw Error("join failed");
}

