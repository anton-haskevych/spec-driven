import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { isCalendarDay } from "../core/schedule";
import { specStateFrom } from "../core/spec-state";
import { planBanner } from "../plan/banner";
import { planJoin } from "../plan/join";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { readWritablePlan } from "../plan/state-source";
import { planTidy, type TidiedFile } from "../plan/tidy";
import { specFieldsFromFiles } from "../plan/upgrade";
import { notesFromFiles } from "../plan/upgrade-notes";
import { parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { blobVersion, isPlainObject } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import type { RecordPort } from "../record/ref";
import { recordLayout, type RecordView } from "../record/view";
import type { ManagedTidyRequest } from "./managed-tidy";

const changed = { ok: false, reason: "verify the complete joined plan, banner and unchanged files before tidying" } as const;

type Project = { dir: string; files: Map<string, string> };

function committedProject(git: Git, sha: string, spec: string, port: RecordPort): Result<Project> {
  const tree = git.run(["ls-tree", "-r", "-z", "--full-tree", sha]);
  const rows = tree.stdout.split("\0");
  if (tree.code || tree.stderr || rows.pop() !== "") return changed;
  const paths = new Map<string, string>();
  const roots: string[] = [];
  for (const row of rows) {
    const [meta, path] = row.split("\t");
    if (!path) return changed;
    const match = /^(?:[^/]+\/)?docs\/specs\/([^/]+)\/(.+)$/.exec(path);
    if (path !== SETTINGS_FILE && (match?.[1] !== spec || !/^(?:CLAUDE\.md|progress\.md|(?:phases|in-flight)\/.+\.md)$/.test(match[2] ?? ""))) continue;
    const id = /^100644 blob ([0-9a-f]+)$/.exec(meta ?? "")?.[1];
    if (!id || !validClaimSha(id) || row !== meta + "\t" + path) return changed;
    paths.set(path, id);
    if (match?.[2] === "CLAUDE.md") roots.push(dirname(path));
  }
  const [dir] = roots;
  if (!dir || roots.length !== 1) return changed;
  const blobs = port.readBlobs([...new Set(paths.values())]);
  if (!blobs.ok) return blobs;
  const files = new Map<string, string>();
  for (const [path, id] of paths) {
    const text = blobs.value.get(id);
    if (text === undefined || blobVersion(text) !== id) return changed;
    if (path.startsWith(dir + "/")) files.set(path.slice(dir.length + 1), text);
  }
  const settings = parseSettings(blobs.value.get(paths.get(SETTINGS_FILE) ?? "") ?? "").settings;
  if (settings.docs !== "main" || !settings.board.record) return changed;
  return { ok: true, value: { dir, files } };
}

function onlyBanner(git: Git, parent: string, banner: string, path: string, text: string): boolean {
  const parents = git.out(["log", "-1", "--format=%P", banner, "--"]);
  if (!parents.ok || parents.value !== parent) return false;
  const diff = git.run(["diff", "--no-renames", "--name-only", "-z", parent, banner, "--"]);
  if (diff.code || diff.stderr || diff.stdout !== path + "\0") return false;
  const entry = git.run(["ls-tree", "-z", banner, "--", ":(literal)" + path]);
  return !entry.code && !entry.stderr && entry.stdout === "100644 blob " + blobVersion(text) + "\t" + path + "\0";
}

export function tidyFiles(git: Git, port: RecordPort, view: RecordView, request: ManagedTidyRequest): Result<{ dir: string; edits: TidiedFile[] }> {
  const { spec, main, banner, defaultBranch } = request;
  const plan = readWritablePlan(view, spec);
  if (!plan || !plan.phases.length || recordLayout(view) !== RECORD_LAYOUT) return changed;
  const { joinedFrom, joinedAt } = plan.spec;
  const day = joinedAt.slice(0, 10);
  if (!validClaimSha(joinedFrom) || !isCalendarDay(day) || !Number.isFinite(Date.parse(joinedAt))
    || git.run(["merge-base", "--is-ancestor", banner, main]).code !== 0) return changed;
  const original = committedProject(git, joinedFrom, spec, port);
  if (!original.ok) return original;
  const { dir, files } = original.value;
  const read = (path: string) => files.get(path);
  const state = specStateFrom({ name: spec, dir }, read);
  const progress = read("progress.md");
  const frozen = progress && planBanner(progress, day);
  if (!frozen || frozen.kind !== "write" || !onlyBanner(git, joinedFrom, banner, dir + "/progress.md", frozen.text)) return changed;

  const expected = planJoin({
    spec, joinedAt, base: { tree: defaultBranch, head: joinedFrom, state }, trees: [], onBase: (file) => files.has(file),
    copy: (phases) => ({ fields: specFieldsFromFiles(read("CLAUDE.md") ?? ""), notes: notesFromFiles(read, phases), prs: [], left: [] }),
  });
  if ("refused" in expected || !isDeepStrictEqual(plan.spec, expected.spec) || !isDeepStrictEqual(plan.phases, expected.phases)) return changed;
  const docs = view.paths().filter((path) => path.startsWith("specs/" + spec + "/phases/"));
  if (!isDeepStrictEqual(docs.toSorted(), plan.phases.map(({ id }) => phaseDocPath(spec, id)).sort())) return changed;
  for (const path of [META_PATH, specDocPath(spec), ...docs]) {
    const raw = view.doc(path);
    if (!isPlainObject(raw) || "version" in raw || "schemaVersion" in raw) return changed;
  }
  const phases = state.phases.flatMap(({ pointer, entry }) => entry === undefined ? [] : [{ pointer, text: entry }]);
  if (phases.length !== plan.phases.length || new Set(phases.map((p) => p.pointer)).size !== phases.length) return changed;

  const current = committedProject(git, main, spec, port);
  if (!current.ok || current.value.dir !== dir) return changed;
  const planned = planTidy(spec, day, { progress: frozen.text, phases });
  const after = new Map(planned.map(({ pointer, text }) => [pointer, text]));
  for (const { pointer, text } of [{ pointer: "progress.md", text: frozen.text }, ...phases]) {
    const now = current.value.files.get(pointer);
    if (now === undefined || (now !== text && now !== after.get(pointer))) return changed;
  }
  const edits = planned.filter(({ pointer, text }) => current.value.files.get(pointer) !== text);
  return { ok: true, value: { dir, edits } };
}
