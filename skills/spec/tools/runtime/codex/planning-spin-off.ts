import { existsSync } from "node:fs";
import { join } from "node:path";
import { preservesDecisions } from "../../plan/file-creation";
import { claimOriginKey } from "../../claims/managed-store";
import { fullCommit } from "../../core/commit";
import { isRecord, parseFrontmatter, type FrontmatterData } from "../../core/frontmatter";
import { gitAt, type Git } from "../../core/git";
import { parsePhaseEdges } from "../../core/phase-edges";
import { NETWORK } from "../../core/remote-push";
import type { Runner } from "../../core/run";
import { statusValues } from "../../core/taxonomy";
import { SPEC_NAME } from "../../launch/title";
import { cleanBase, ideaPaths, planningStatus, type Draft } from "./planning-entry-local";
import type { PlanningScope } from "./planning-evidence";

interface Seed {
  spec: string;
  source: string;
  originKey: string;
  stub: FrontmatterData;
  material: string;
  references?: string;
}

function required(ok: unknown): asserts ok {
  if (!ok) throw Error("The published spin-off or its dependencies changed.");
}

function read(git: Git, ...args: string[]) {
  const result = git.run(args);
  required(!result.code && !result.stderr);
  return result.stdout;
}

function sourceFiles(git: Git, source: string, ...paths: string[]) {
  const rows = read(git, "ls-tree", "-r", "-z", source, "--", ...paths).split("\0");
  required(rows.pop() === "");
  return rows.map(row => {
    const [meta, path, ...rest] = row.split("\t");
    required(meta?.startsWith("100644 blob ") && path && !rest.length);
    return path;
  });
}

function document(git: Git, source: string, path: string) {
  const text = read(git, "cat-file", "blob", source + ":" + path);
  const parsed = parseFrontmatter(text);
  required(parsed.kind === "ok" && parsed.body.trim());
  return parsed;
}

function checkResearch(git: Git, head: string, dir: string, path: string) {
  required(path.startsWith(dir) && /^research\/[\w.-]+\.md$/.test(path.slice(dir.length)) && !path.includes("-wave-0-"));
  const { lens, wave } = document(git, head, path).data;
  required((lens === "craft" && wave !== 0)
    || (lens === "implementation" && typeof wave === "number" && Number.isInteger(wave) && wave > 0));
}

function localAdditions(git: Git, source: string, head: string, dir: string, publishedBrief: boolean) {
  if (head === source) return;
  let saved = source;
  if (!publishedBrief) {
    const brief = dir + "product-brief.md";
    saved = read(git, "log", "-1", "--format=%H", head, "--", brief).trim();
    required(fullCommit(saved) && read(git, "rev-list", "--parents", "-1", saved).trim() === saved + " " + source);
    required(read(git, "diff", "--name-status", "--no-renames", "-z", source, saved) === "A\0" + brief + "\0");
  }
  const files = read(git, "diff", "--name-status", "--no-renames", "-z", saved, head).split("\0");
  required(files.pop() === "" && files.length % 2 === 0);
  for (let i = 0; i < files.length; i += 2) {
    required(files[i] === "A");
    checkResearch(git, head, dir, files[i + 1]!);
  }
}

function prepStatusEvidence(git: Git, source: string, status: unknown) {
  if (status === "prep") return [];
  required(status === "active");
  const taxonomy = ".claude/taxonomy.md";
  const paths = sourceFiles(git, source, taxonomy);
  required(paths.length === 1 && paths[0] === taxonomy);
  const statuses = statusValues(read(git, "cat-file", "blob", source + ":" + taxonomy));
  required(planningStatus(statuses, "prep") === status);
  return paths;
}

function parentDependencies(git: Git, source: string, from: string, spec: string) {
  const dependencies: string[] = [];
  const base = "docs/specs/" + from + "/";
  const files = sourceFiles(git, source, base + "CLAUDE.md", base + "phases");
  required(files.includes(base + "CLAUDE.md"));
  const waiting: string[] = [];
  for (const path of files) {
    if (!path.endsWith(".md")) continue;
    const parsed = parseFrontmatter(read(git, "cat-file", "blob", source + ":" + path));
    required(parsed.kind !== "invalid");
    if (parsed.kind !== "ok") continue;
    const { needs, needsDeployed } = parsePhaseEdges(parsed.data);
    const requirements = [["needs", needs], ["needs-deployed", needsDeployed]] as const;
    for (const [kind, refs] of requirements) {
      if (!refs.some(edge => edge === spec || edge.startsWith(spec + "#"))) continue;
      required(!/[`\r\n]/.test(path));
      if (!waiting.includes(path)) waiting.push(path);
      dependencies.push("- `" + path + "` " + kind + " " + JSON.stringify(refs));
    }
  }
  return { waiting, dependencies };
}

function seedMaterial(git: Git, spec: string, source: string) {
  const dir = "docs/specs/" + spec + "/";
  const seed = dir + "seed.md";
  const { data, body } = document(git, source, seed);
  const from = data.from;
  const sender = data["from-session"];
  required(typeof from === "string" && SPEC_NAME.test(from) && from !== spec
    && (sender === undefined || (typeof sender === "string" && sender.trim())));
  const { data: stub } = document(git, source, dir + "CLAUDE.md");
  const rules = prepStatusEvidence(git, source, stub.status);
  required(Array.isArray(stub.related));
  const requests = stub.related.flatMap(row =>
    isRecord(row) && typeof row[from] === "string" && row[from].trim() ? [row[from]] : []);
  required(requests.length);
  const quote = (content: string) => content.trimEnd().split("\n").map(line => "> " + line).join("\n");
  const research: string[] = [];
  const inherited: string[] = [];
  const prep = sourceFiles(git, source, dir);
  const brief = dir + "product-brief.md";
  const publishedBrief = prep.includes(brief);
  for (const path of prep) {
    if (path === seed || path === dir + "CLAUDE.md" || path === brief) continue;
    const local = path.slice(dir.length);
    if (publishedBrief && !local.includes("-wave-0-")) {
      checkResearch(git, source, dir, path);
      continue;
    }
    required(/^research\/\d{4}-\d\d-\d\d-wave-0-[\w.-]+\.md$/.test(local));
    const { data: prior, body: findings } = document(git, source, path);
    required(prior.lens === "inherited" && prior.wave === 0 && prior.from === from);
    inherited.push(local);
    research.push("Inherited research from `" + path + "`\n\n" + quote(findings));
  }
  const { waiting, dependencies } = parentDependencies(git, source, from, spec);
  const paths = [seed, dir + "CLAUDE.md", ...inherited.map(path => dir + path), ...waiting, ...rules];
  const manifest = read(git, "--literal-pathspecs", "ls-tree", "-r", "-z", source, "--", ...paths);
  required(manifest.split("\0").length === paths.length + 1);
  const pin = Bun.CryptoHasher.hash("sha256", manifest, "hex");
  const material = ["## Spin-off from " + from, "Parent request in `" + dir + "CLAUDE.md`\n\n" + requests.map(quote).join("\n"),
    "Original seed from `" + seed + "`\n\n" + quote(body),
    dependencies.length ? "Parent dependencies\n\n" + dependencies.join("\n") : "No waiting parent dependency is declared.",
    ...research, "Source check " + pin].join("\n\n");
  return { from, sender, stub, publishedBrief, inherited, waiting, material };
}

export function committedSpinOffMaterial(git: Git, spec: string, head: string) {
  if (!read(git, "ls-tree", "-z", head, "--", "docs/specs/" + spec + "/seed.md")) return;
  return seedMaterial(git, spec, head).material;
}

export function researchProposal(selection: { endpoint: string; plugin: string; message: string; skillPath: string },
  saved: string, brief: string, material?: string) {
  const { endpoint, plugin, message, skillPath } = selection;
  const binding = Bun.CryptoHasher.hash("sha256", JSON.stringify([endpoint, plugin, message, skillPath]), "hex").slice(0, 16);
  const proposal = "Brief saved locally at " + saved + " (session " + binding + ")\n\n" + brief;
  return material ? proposal + "\n\n" + material : proposal;
}

export function publishedSpinOff(scope: Pick<PlanningScope, "cwd" | "original" | "spec">, runner: Runner) {
  const { cwd, original, spec } = scope;
  const git = gitAt(cwd, runner);
  const parent = gitAt(original, runner);
  const source = read(parent, "rev-parse", "--verify", "HEAD").trim();
  const originalOrigin = claimOriginKey(parent);
  const pilotOrigin = claimOriginKey(git);
  const tip = git.run(["ls-remote", "--exit-code", "origin", "HEAD"], NETWORK);
  required(fullCommit(source) && originalOrigin.ok && pilotOrigin.ok && originalOrigin.value
    && originalOrigin.value === pilotOrigin.value && cleanBase(parent, scope, source)
    && !tip.code && !tip.stderr && tip.stdout === source + "\tHEAD\n");
  return { ...seedMaterial(git, spec, source), source, originKey: originalOrigin.value };
}

export function spinOff(scope: PlanningScope, runner: Runner, head: string, fresh: boolean): Seed | undefined {
  const { cwd, original, spec, author } = scope;
  const dir = "docs/specs/" + spec + "/";
  const seed = dir + "seed.md";
  if (![cwd, original].some(root => existsSync(join(root, seed)))) return;
  const git = gitAt(cwd, runner);
  const { open, closed } = ideaPaths(spec);
  required(fresh && ![open, closed].some(path => existsSync(join(cwd, path))));
  const { from, sender, stub, publishedBrief, inherited, waiting, material, source, originKey } = publishedSpinOff(scope, runner);
  required(typeof sender !== "string" || sender.trim() !== author.id);
  localAdditions(git, source, head, dir, publishedBrief);
  if (publishedBrief) return { spec, source, originKey, stub, material };
  const references = ["", "", "## Spin-off source", "", "Seeded from " + from + " at " + source + ".",
    "Original request and decisions in [seed.md](seed.md).",
    ...inherited.map(file => "- Inherited research in [" + file + "](" + file + ")"),
    ...waiting.map(file => "- Parent dependency in `" + file + "`"), ""].join("\n");
  return { spec, source, originKey, stub, material, references };
}

export function preservesParent(seed: Pick<Seed, "stub" | "spec">, draft: readonly Draft[]) {
  const header = draft.find(file => file.path === "docs/specs/" + seed.spec + "/CLAUDE.md")?.text;
  if (!header) return false;
  const plan = parseFrontmatter(header);
  return plan.kind === "ok" && preservesDecisions(seed.stub, plan.data);
}
