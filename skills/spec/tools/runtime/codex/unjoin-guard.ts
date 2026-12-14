import { lstatSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimsDir } from "../../claims/store";
import type { ExportScope } from "../../commands/managed-export";
import { committedDocuments } from "../../commands/managed-pickup";
import type { Git } from "../../core/git";
import { specStateFrom } from "../../core/spec-state";
import { bannerLine, withoutBoardLines } from "../../plan/banner";
import { planJoin } from "../../plan/join";
import { readSpecPrDocs } from "../../plan/pr-sync";
import { readWritablePlan } from "../../plan/state-source";
import { prDocsFromFiles, specFieldsFromFiles } from "../../plan/upgrade";
import { RECORD_REF } from "../../record/layout";
import { MAX_OPS } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import { SESSIONS_FOLDER } from "../../sessions/session-doc";
import { quietWriterState } from "../writer-drained";
import { unchangedWriterOrigin } from "../writer-state";

export function clearForUnjoin(git: Git, common: string, tip: string) {
  const claims = claimsDir(git);
  if (!claims.ok || !quietWriterState(common)) return false;
  const folder = lstatSync(claims.value, { throwIfNoEntry: false });
  if (folder && (!folder.isDirectory() || readdirSync(claims.value).length)) return false;
  return unchangedWriterOrigin(git, [tip + "\t" + RECORD_REF]);
}

export function publishedPlan(git: Git, scope: ExportScope, view: RecordView) {
  const { head, spec, branch, projectDir, files, remove } = scope;
  const plan = readWritablePlan(view, spec);
  const progress = files[0];
  if (!plan || !progress || plan.questions?.length || !remove.length || remove.length > MAX_OPS
    || view.paths().some(path => path.startsWith(SESSIONS_FOLDER)) || files.some(file => file.before !== file.staged)) return false;
  const dir = dirname(progress.path);
  const links = join(dir, "pr-opening.md");
  const index = git.run(["--no-replace-objects", "--literal-pathspecs", "diff", "--cached", "--quiet", "--no-ext-diff",
    "--no-textconv", head, "--", links, join(dir, "CLAUDE.md")]);
  if (index.code || index.stderr) return false;
  const linked = git.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", head, "--", links]);
  if (!linked.ok || !linked.value && lstatSync(join(projectDir, links), { throwIfNoEntry: false })) return false;
  const docs = committedDocuments(git, projectDir, head, [
    ...files.map(file => file.path), join(dir, "CLAUDE.md"), ...(linked.value ? [links] : []),
  ]);
  if (!docs) return false;
  const read = (path: string) => docs.get(join(dir, path));
  const text = read("progress.md");
  const day = plan.spec.joinedAt.slice(0, 10);
  if (!text || !text.split("\n").includes(bannerLine(day))) return false;
  const state = specStateFrom({ name: spec, dir: join(projectDir, dir) },
    name => name === "progress.md" ? withoutBoardLines(text) : read(name));
  const restored = planJoin({ spec, joinedAt: plan.spec.joinedAt, trees: [], base: { state, head, tree: branch },
    onBase: name => read(name) !== undefined });
  if ("refused" in restored || restored.phases.length !== plan.phases.length) return false;
  for (const [index, restoredPhase] of restored.phases.entries()) {
    const actual = plan.phases[index]!;
    const tasks = restoredPhase.tasks.map((task, i) => {
      const expected = actual.tasks[i];
      if (expected?.evidence && task.evidence === head && task.text === expected.text + " — " + expected.evidence)
        return { ...task, text: expected.text, evidence: expected.evidence };
      return task;
    });
    if (!isDeepStrictEqual({ ...restoredPhase, tasks }, actual)) return false;
  }
  const { joinedFrom, planVersion } = plan.spec;
  if (!isDeepStrictEqual(plan.spec, { ...restored.spec, joinedFrom, planVersion, ...specFieldsFromFiles(read("CLAUDE.md") ?? "") })) return false;
  const { prs, left } = prDocsFromFiles(spec, restored.phases, docs.get(links) ?? "", () => undefined);
  const existing = readSpecPrDocs(view, spec);
  return !left.length && prs.length === existing.length && prs.every(pr => existing.some(doc => isDeepStrictEqual(pr, doc)));
}
