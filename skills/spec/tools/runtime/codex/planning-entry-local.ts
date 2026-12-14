import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_DIR, CLOSED_DIR, backlogNewline, parseBacklogItem } from "../../backlog/items";
import { fullCommit } from "../../core/commit";
import { parseFrontmatter } from "../../core/frontmatter";
import { setFrontmatterLine } from "../../core/frontmatter-patch";
import { gitAt, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { allowedFieldValues, allowedStatuses } from "../../core/taxonomy";
import { checkBacklogItem } from "../../doctor/backlog-item";
import { loadNodes } from "../../graph/nodes";
import { creationPhase, preservesDecisions, validFilePlan, validPlanHeader } from "../../plan/file-creation";
import { loadGates } from "../../playbook/gates";
import { commitOnto } from "../../publish/commit-onto";
import { verifiedIndexForRemoval } from "../../trees/uncommitted";
import type { PlanningScope } from "./planning-evidence";

export type Draft = { path: string; text: string };
type Edit = { path: string; text?: string; before?: string };
const changed = { ok: false, reason: "Planning checkout changed. Preserve the checkout and inspect the index before retrying." } as const;

export function creationFiles(spec: string, draft: readonly Draft[]) {
  const required = new Set(["CLAUDE.md", "progress.md", "ledger/INDEX.md", "phases"]);
  const seen = new Set<string>();
  const files: Draft[] = [];
  for (const { path, text } of draft) {
    if (typeof path !== "string" || typeof text !== "string"
      || !(creationPhase(path) || /^(CLAUDE|progress|design|technical|code-map|pr-opening|ledger\/[\w-][\w.-]*)\.md$/.test(path))
      || seen.has(path.toLowerCase()) || !text.trim() || text.includes("\0") || Buffer.from(text).toString() !== text) return;
    seen.add(path.toLowerCase());
    required.delete(path.startsWith("phases/") ? "phases" : path);
    files.push({ path: "docs/specs/" + spec + "/" + path, text });
  }
  if (!required.size) return files.sort((a, b) => a.path < b.path ? -1 : 1);
}

export function ideaPaths(spec: string) {
  return { open: join(BACKLOG_DIR, spec + ".md"), closed: join(BACKLOG_DIR, CLOSED_DIR, spec + ".md") };
}

// Verification also runs after staging the new brief. Classify the starting tree throughout.
export function unbriefedResearch({ cwd, original, spec }: PlanningScope, runner: Runner, base: string) {
  const dir = "docs/specs/" + spec + "/";
  const ideas = Object.values(ideaPaths(spec));
  if ([cwd, original].some(root => ideas.some(path => lstatSync(join(root, path), { throwIfNoEntry: false })))) return;
  const parent = gitAt(original, runner);
  const committed = parent.run(["ls-tree", "-z", "HEAD", "--", ...ideas]);
  const indexed = parent.run(["ls-files", "-z", "--", ...ideas]);
  if ([committed, indexed].some(result => result.code || result.stderr || result.stdout)) return;

  const tree = gitAt(cwd, runner).run(["ls-tree", "-r", "-z", base, "--", dir, ...ideas]);
  const rows = tree.stdout.split("\0");
  if (tree.code || tree.stderr || rows.pop() !== "") return;
  const snapshots: string[] = [];
  for (const row of rows) {
    const [meta, path, ...extra] = row.split("\t");
    if (!meta?.startsWith("100644 blob ") || !path?.startsWith(dir) || extra.length) return;
    if (path === dir + "CLAUDE.md") {
      const stub = parseFrontmatter(readFileSync(join(cwd, path), "utf8"));
      const status = planningStatus(allowedStatuses(cwd), "prep");
      if (stub.kind !== "ok" || !status || stub.data.status !== status) return;
    } else if (/^research\/[\w.-]+\.md$/.test(path.slice(dir.length))) snapshots.push(path);
    else return;
  }
  if (snapshots.length) return snapshots;
}

export function ideaEdit({ cwd, spec }: Pick<PlanningScope, "cwd" | "spec">, quote: string, title?: string) {
  const { open, closed } = ideaPaths(spec);
  if (existsSync(join(cwd, closed)) || existsSync(join(cwd, "docs/specs", spec))) return;
  if (title !== undefined) {
    if (!title.trim() || /[\r\n\0]/.test(title) || existsSync(join(cwd, open))) return;
    return { path: open, text: ["---", "title: " + JSON.stringify(title), "---", quote, ""].join("\n") };
  }
  if (!existsSync(join(cwd, open))) return;
  const before = readFileSync(join(cwd, open), "utf8");
  const item = parseBacklogItem(open, spec, before);
  if (!item?.body || item.resolution || item.body.includes(quote.trim())) return;
  const newline = backlogNewline(before);
  return { path: open, before, text: before + (before.endsWith("\n") ? "" : newline) + quote + newline };
}

type IdeaEnding = { action: "close" | "drop"; reason: string } | { action: "promote" };

export function archiveIdea({ cwd, spec }: Pick<PlanningScope, "cwd" | "spec">, ending: IdeaEnding) {
  const { open, closed } = ideaPaths(spec);
  if (!existsSync(join(cwd, open)) || existsSync(join(cwd, closed)) || existsSync(join(cwd, "docs/specs", spec))) return;
  const before = readFileSync(join(cwd, open), "utf8");
  const parsed = parseFrontmatter(before);
  if (parsed.kind !== "ok" || Object.hasOwn(parsed.data, "resolution")) return;
  const item = parseBacklogItem(open, spec, before);
  const resolution = ending.action === "promote" ? "promoted → docs/specs/" + spec + "/"
    : ending.action === "drop" ? "dropped — " + ending.reason : ending.reason;
  const patched = setFrontmatterLine(before, "resolution", ending.action === "promote" ? resolution : JSON.stringify(resolution));
  if (!item?.body || patched.kind !== "ok" || parseBacklogItem(closed, spec, patched.text)?.resolution !== resolution
    || checkBacklogItem(closed, patched.text, true).some(issue => issue.severity === "error")) return;
  return { item, resolution, remove: { path: open, before }, archive: { path: closed, text: patched.text } };
}

export function planningStatus(statuses: readonly string[], stage: "prep" | "draft") {
  return statuses.includes(stage) ? stage : statuses.includes("active") ? "active" : undefined;
}

export function promotion(scope: PlanningScope, brief: string, day: string): Edit[] | undefined {
  const dir = "docs/specs/" + scope.spec;
  const move = archiveIdea(scope, { action: "promote" });
  const status = planningStatus(allowedStatuses(scope.cwd), "prep");
  if (!move || !brief.trim() || !status) return;
  const { item, remove, archive } = move;
  const header = ["---", "status: " + status, "created: " + day, "updated: " + day];
  if (item.priority) header.push("priority: " + item.priority);
  if (item.due) header.push("due: " + item.due);
  return [
    remove, archive,
    { path: dir + "/CLAUDE.md", text: [...header, "---", "# " + item.title, ""].join("\n") },
    { path: dir + "/product-brief.md", text: brief + "\n\n## Original idea\n\n" + item.body + "\n" },
  ];
}

export function intactPrep(git: Git, spec: string, saved: string, head: string) {
  if (saved === head) return true;
  if (!git.out(["merge-base", "--is-ancestor", saved, head]).ok) return false;
  // An endpoint diff would hide a snapshot added and then replaced during research.
  const history = ["log", "--full-history", "-m", "--no-renames", "--format=%H", "-1", saved + ".." + head];
  const dir = "docs/specs/" + spec;
  const stub = git.run([...history, "--", dir + "/CLAUDE.md", ideaPaths(spec).closed]);
  const research = git.run([...history, "--diff-filter=a", "--", dir + "/research"]);
  return [stub, research].every(result => !result.code && !result.stderr && !result.stdout);
}

export function creation(scope: PlanningScope, draft: readonly Draft[]): Edit[] | undefined {
  const dir = "docs/specs/" + scope.spec + "/";
  const path = dir + "CLAUDE.md";
  const statuses = allowedStatuses(scope.cwd);
  const status = planningStatus(statuses, "draft");
  const files = new Map(draft.map(file => [file.path.slice(dir.length), file.text]));
  const header = files.get("CLAUDE.md");
  if (!header || !status || !validPlanHeader(header, status, field => allowedFieldValues(scope.cwd, field))) return;
  if (!validFilePlan(scope.spec, files, loadNodes(scope.cwd), loadGates(scope.cwd))) return;
  if (!existsSync(join(scope.cwd, path))) return [...draft];
  const before = readFileSync(join(scope.cwd, path), "utf8");
  const prep = parseFrontmatter(before);
  const expected = planningStatus(statuses, "prep");
  if (prep.kind !== "ok" || !expected || prep.data.status !== expected) return;
  const plan = parseFrontmatter(header);
  if (plan.kind !== "ok" || before === header || !preservesDecisions(prep.data, plan.data)) return;
  return draft.map(file => file.path === path ? { ...file, before } : file);
}

export function cleanBase(git: Git, scope: Pick<PlanningScope, "spec" | "cwd">, head: string) {
  const revision = git.out(["rev-parse", "--verify", "HEAD"]);
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all"]);
  const { open, closed } = ideaPaths(scope.spec);
  const ignored = git.run(["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", open, closed, "docs/specs/" + scope.spec]);
  return revision.ok && revision.value === head && verifiedIndexForRemoval(git)
    && [status, ignored].every(result => !result.code && !result.stderr && !result.stdout);
}

function matches(cwd: string, path: string, text?: string) {
  const file = join(cwd, path);
  return text === undefined ? !existsSync(file) : readFileSync(file).equals(Buffer.from(text));
}

export async function commitPlanningFiles(scope: PlanningScope, runner: Runner, base: string, edits: Edit[],
  verify: (staged: boolean, candidate: string) => Promise<Result<string>>): Promise<Result<string>> {
  const { cwd, spec } = scope;
  const git = gitAt(cwd, runner);
  const ref = git.out(["symbolic-ref", "-q", "HEAD"]);
  if (!ref.ok || !ref.value.startsWith("refs/heads/") || !fullCommit(base) || !cleanBase(git, scope, base)) return changed;
  let index = "";
  for (const { path, text, before } of edits) {
    if (!matches(cwd, path, before) || (text !== undefined && (text.includes("\0") || Buffer.from(text).toString() !== text))) return changed;
    if (before !== undefined) {
      const old = git.run(["cat-file", "blob", base + ":" + path]);
      if (old.code || old.stderr || old.stdout !== before) return changed;
    }
    if (text === undefined) index += "0 " + "0".repeat(base.length) + "\t" + path + "\0";
    else {
      const blob = git.out(["hash-object", "-w", "--stdin"], { stdin: text });
      if (!blob.ok || !fullCommit(blob.value)) return changed;
      index += "100644 blob " + blob.value + "\t" + path + "\0";
    }
  }
  const creating = edits.some(edit => edit.path === "docs/specs/" + spec + "/progress.md");
  const pending = creating ? "\n\nIndependent review and publication pending. No board changes, sync or push." : "";
  const commit = commitOnto(git, base, index, "Plan " + spec + " locally" + pending);
  if (!commit.ok || !fullCommit(commit.value)) return changed;
  const next = commit.value;
  const before = await verify(false, next);
  if (!before.ok) return before;
  const pinned = () => {
    const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
    return branch.ok && branch.value === ref.value;
  };
  if (!pinned() || !cleanBase(git, scope, base) || !edits.every(e => matches(cwd, e.path, e.before))
    || !git.out(["read-tree", "-m", "-u", base, next]).ok) return changed;
  const after = await verify(true, next);
  if (!after.ok) return { ok: false, reason: after.reason + " Inspect staged local files before proceeding." };
  if (!pinned() || !edits.every(e => matches(cwd, e.path, e.text))
    || !git.out(["diff", "--quiet", "--cached", next, "--"]).ok
    || !git.out(["diff", "--quiet", "--"]).ok
    || !git.out(["update-ref", ref.value, next, base]).ok) return changed;
  return { ok: true, value: next };
}
