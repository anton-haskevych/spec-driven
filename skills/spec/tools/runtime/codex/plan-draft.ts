import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { specCardSeed } from "../../cards/spec-card";
import { isPrGroup } from "../../claims/pr-claim";
import { committedDocuments } from "../../commands/managed-pickup";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { isRecord, parseFrontmatter } from "../../core/frontmatter";
import type { Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { isOffered } from "../../core/people";
import { findSpecs, resolveSpec } from "../../core/spec-folders";
import { readFocusFields, readShipField } from "../../core/spec-meta";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { planApply, type ApplyStamp } from "../../plan/apply";
import { progressStub } from "../../plan/banner";
import { specFieldsFromFiles } from "../../plan/upgrade";
import { SETTINGS_FILE } from "../../playbook/settings";
import { dependencies } from "./phase-structure-source";

const digest = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");

export function parseApply(argv: readonly string[]) {
  const [command, action, spec, flag, file] = argv;
  if (command === "plan" && action === "apply" && flag === "--file" && argv.length === 5
    && typeof spec === "string" && SPEC_NAME.test(spec) && typeof file === "string" && file.endsWith(".json")
    && file.trim() === file && file.isWellFormed() && terminalWord(file) && !file.startsWith("-")
    && !file.split("/").some(part => part === ".." || part === ".git")) return { spec, file };
}

export function draftPlan(spec: string, value: unknown, stamp: ApplyStamp) {
  if (!isRecord(value) || Object.keys(value).length !== 1 || !Array.isArray(value.phases)) return;
  const input = value.phases;
  const plan = planApply(spec, value, stamp);
  if ("problems" in plan) return;
  const paths = new Set<string>();
  const ids = new Set<string>();
  for (const [index, phase] of plan.phases.entries()) {
    const raw = input[index];
    if (!isRecord(raw) || !isPhaseId(phase.id) || normalizePhaseHint(phase.id) !== phase.id
      || ids.has(phase.id.toLowerCase()) || paths.has(phase.file.toLowerCase())
      || !/^phases\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\.md|\/plan\.md)$/.test(phase.file)
      || phase.deployed || phase.parks || phase.handoff || (phase.pr && !isPrGroup(phase.pr))
      || !dependencies(plan, phase) || [phase.needs, phase.sameFilesAs, phase.needsDeployed].some(list =>
        list && new Set(list).size !== list.length)) return;
    const tasks = phase.tasks.map(t => t.text);
    if (!isDeepStrictEqual({ code: true, outcome: "", tasks: [], ...raw }, { ...phase, tasks })) return;
    if (![phase.title, ...tasks].every(text => text.isWellFormed() && terminalWord(text))) return;
    ids.add(phase.id.toLowerCase());
    paths.add(phase.file.toLowerCase());
  }
  return plan;
}

function regular(file: string) {
  if (realpathSync.native(file) !== file) return;
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd, { bigint: true });
    if (!info.isFile() || info.nlink !== 1n || info.size > 262144n) return;
    const bytes = readFileSync(fd);
    const after = lstatSync(file, { bigint: true });
    if (info.dev !== after.dev || info.ino !== after.ino || info.ctimeNs !== after.ctimeNs) return;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    if (text.trim() && !text.includes("\0")) return text;
  } finally { closeSync(fd); }
}

type Source = { cwd: string; git: Git; main: string; projectDir: string; who: string };

export function draftSource(source: Source, input: { spec: string; file: string }, stamp: ApplyStamp) {
  const { cwd, git, main, projectDir, who } = source;
  const { spec } = input;
  const file = resolve(cwd, input.file);
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string" || realpathSync.native(folder.dir) !== folder.dir
    || ![cwd, realpathSync.native(tmpdir())].some(dir => file.startsWith(dir + sep))) return;
  const inSpec = (path: string) => relative(cwd, join(folder.dir, path));
  const progress = join(folder.dir, "progress.md");
  const path = inSpec("progress.md");
  if (lstatSync(progress, { throwIfNoEntry: false })) return;
  const published = findSpecs(projectDir, spec);
  if (published.length > 1 || published.some(row => relative(projectDir, row.dir) !== relative(cwd, folder.dir))) return;
  const absent = (args: string[]) => {
    const result = git.run(["--no-replace-objects", "--literal-pathspecs", ...args, "--", path]);
    return !result.code && !result.stderr && !result.stdout;
  };
  if (!absent(["ls-files", "--stage"]) || ![main, stamp.joinedFrom].every(head => absent(["ls-tree", head]))) return;
  const draft = regular(file);
  const parsed = draft && parseJson(draft);
  const plan = draft && draftPlan(spec, parsed, stamp);
  if (!draft || !plan) return;
  const guide = regular(join(folder.dir, "CLAUDE.md"));
  if (!guide) return;
  const header = parseFrontmatter(guide);
  if (header.kind === "invalid" || (header.kind === "ok"
    && (readFocusFields(header.data).problems.length || readShipField(header.data).problems.length))) return;
  const fields = specFieldsFromFiles(guide);
  if (!isOffered(fields.owner, who)) return;
  const hashes = new Map([[inSpec("CLAUDE.md"), digest(guide)]]);
  for (const phase of plan.phases) {
    const text = regular(join(folder.dir, phase.file));
    if (!text) return;
    const front = parseFrontmatter(text);
    if (front.kind === "invalid" || (front.kind === "ok" && front.data.gate !== undefined && front.data.gate !== phase.gate)) return;
    hashes.set(inSpec(phase.file), digest(text));
  }
  const publishedPaths = git.run(["--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", "--name-only", main, "--", ...hashes.keys()]);
  if (publishedPaths.code || publishedPaths.stderr || !committedDocuments(git, cwd, main,
    [SETTINGS_FILE, ...publishedPaths.stdout.split("\0").filter(Boolean)])) return;
  const pin = { file, digest: digest(draft), hashes: [...hashes], path };
  const prepared = { ...plan, spec: { ...plan.spec, ...fields }, card: specCardSeed(guide, spec) };
  const stub = progressStub("", spec, stamp.joinedAt.slice(0, 10));
  return { prepared, pin, progress, stub, guide, draft: parsed };
}

export function planRoute(argv: readonly string[]) {
  const start = parseApply(argv);
  const [command, mode, turn] = argv;
  const prior = command === "reconcile" && mode === "plan" && argv.length === 3 && typeof turn === "string"
    && turn && terminalWord(turn) ? turn : undefined;
  const reconcile = !!prior || isDeepStrictEqual(argv, ["reconcile", "plan"]);
  const confirm = reconcile || isDeepStrictEqual(argv, ["reply", "plan"]);
  if (confirm || start) return { start, confirm, reconcile, prior };
}
