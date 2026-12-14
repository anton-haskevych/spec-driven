import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { NETWORK } from "../../core/remote-push";
import type { Runner } from "../../core/run";
import { checkoutPath, terminalWord } from "../../launch/request";
import { SETTINGS_FILE } from "../../playbook/settings";
import { preparePublication } from "../../publish/managed-handoff";
import { RECORD_REF } from "../../record/layout";
import { verifiedIndexForRemoval } from "../../trees/uncommitted";
import type { PlanningScope } from "./planning-evidence";

export interface PlanningAuthority {
  scope: PlanningScope;
  generation: string;
  origin: string;
  originKey: string;
  defaultBranch: string;
  main: string;
}

export function localRunner(runner: Runner): Runner {
  return { run: (argv, options) => runner.run(argv, {
    ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "file", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" },
  }) };
}

function sameOrigin(git: Git, project: PlanningAuthority) {
  const key = claimOriginKey(git);
  const url = git.out(["remote", "get-url", "origin"]);
  return key.ok && !!key.value && key.value === project.originKey && url.ok && checkoutPath(url.value)
    && realpathSync(url.value) === project.origin;
}

export function atDestination(project: PlanningAuthority, runner: Runner, expected: string): boolean {
  const { scope: { cwd, original, spec }, defaultBranch, origin, main, generation } = project;
  const git = gitAt(cwd, runner);
  const ref = "refs/heads/" + defaultBranch;
  if (!generation.trim() || !fullCommit(main) || !terminalWord(defaultBranch) || !checkoutPath(origin)
    || !git.out(["check-ref-format", ref]).ok || !sameOrigin(git, project) || !sameOrigin(gitAt(original, runner), project)) return false;
  const bare = gitAt(origin, runner).out(["rev-parse", "--is-bare-repository"]);
  if (!bare.ok || bare.value !== "true") return false;
  const listed = git.run(["ls-remote", "--symref", origin, "HEAD", ref, RECORD_REF, CLAIM_REFS + "/" + spec + "/*"], NETWORK);
  const wanted = ["ref: " + ref + "\tHEAD", expected + "\tHEAD", expected + "\t" + ref];
  return !listed.code && !listed.stderr && isDeepStrictEqual(listed.stdout.trimEnd().split("\n").sort(), wanted.sort());
}

export function currentProject(project: PlanningAuthority, runner: Runner, head: string): boolean {
  const { scope: { cwd, original, spec }, main } = project;
  for (const [path, expected] of [[original, main], [cwd, head]] as const) {
    const git = gitAt(path, runner);
    const tip = git.out(["rev-parse", "--verify", "HEAD"]);
    const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--ignored",
      "--", SETTINGS_FILE, "docs/specs/" + spec]);
    if (!tip.ok || tip.value !== expected || status.code || status.stderr || status.stdout || !verifiedIndexForRemoval(git)) return false;
  }
  return atDestination(project, runner, main);
}

export function publicationAuthor(git: Git, head: string, publish: string) {
  const identity = git.out(["var", "GIT_AUTHOR_IDENT"]);
  const author = identity.ok && /^(.+ <[^<>]+>) [0-9]+ [+-][0-9]{4}$/.exec(identity.value)?.[1];
  if (!author || !fullCommit(head) || !fullCommit(publish)) return;
  for (const commit of [head, publish, publish + "^2"]) {
    const observed = git.out(["--no-replace-objects", "show", "-s", "--no-show-signature", "--no-notes",
      "--format=%an <%ae>%x00%cn <%ce>", commit, "--"]);
    if (!observed.ok || observed.value !== [author, author].join("\0")) return;
  }
  return author;
}

export function planningSnapshot(project: PlanningAuthority, runner: Runner, head: string, offered?: string) {
  const { scope: { cwd, spec }, main, defaultBranch } = project;
  const git = gitAt(cwd, runner);
  const specDir = "docs/specs/" + spec + "/";
  const prepared = preparePublication(git, { defaultBranch, spec, specDir, docs: "main", board: false, handoffFiles: [specDir] });
  if (!prepared.ok) return prepared;
  const publish = offered ?? prepared.value.publish;
  const invalid = { ok: false, reason: "A new plan must publish only its own regular Markdown files on the verified default branch." } as const;
  if (prepared.value.main !== main || !prepared.value.publish || !publish || !fullCommit(publish)) return invalid;
  const snapshot = git.out(["rev-parse", publish + "^2"]);
  if (!snapshot.ok || !fullCommit(snapshot.value)) return invalid;
  const files: string[] = [];
  for (const [commit, parents] of [[publish, main + " " + snapshot.value], [snapshot.value, main]] as const) {
    const lineage = git.out(["rev-list", "--parents", "-1", commit]);
    if (!lineage.ok || lineage.value !== commit + " " + parents ||
      !git.out(["diff", "--quiet", head, commit, "--", specDir]).ok) return invalid;
    const diff = git.run(["diff", "--no-renames", "--raw", "-z", main, commit, "--"]);
    const rows = diff.stdout.split("\0");
    if (diff.code || diff.stderr || rows.pop() !== "" || !rows.length || rows.length % 2) return invalid;
    for (let i = 0; i < rows.length; i += 2) {
      const file = rows[i + 1]!;
      if (!/^:(000000|100644) 100644 [a-f0-9]+ [a-f0-9]+ [AM]$/.test(rows[i]!) || !file.startsWith(specDir)
        || !/^(?:[\w-]+\/)*[\w-][\w.-]*\.md$/.test(file.slice(specDir.length))) return invalid;
      if (commit === publish) files.push(file);
    }
  }
  const author = publicationAuthor(git, head, publish);
  if (!author) return invalid;
  return { ok: true, value: { publish, files, author } } as const;
}
