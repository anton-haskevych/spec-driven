import { existsSync, statSync } from "node:fs";
import { gitAt } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import { listSpecs } from "../core/spec-folders";
import { hasBoardBanner } from "../plan/banner";
import { isAbsolute, join } from "node:path";
import { readTextIfExists } from "../core/files";
import { count, oneOf, stringArray } from "../core/read-fields";
import { isRecord, parseFrontmatter, type FrontmatterData } from "../core/frontmatter";
import { isGateKind, type GateKind } from "../core/gate";
import { SHIP_MODES, type ShipMode } from "../core/spec-meta";
import { docsOf, type AnySpec, type CommittedDocs } from "../core/spec-docs";

export const SETTINGS_FILE = join("docs", "specs", "_playbook", "settings.md");

const DOCS_HOMES = ["main", "branch"] as const;
export const MERGE_METHODS = ["squash", "merge", "rebase"] as const;
export type MergeMethod = (typeof MERGE_METHODS)[number];

export interface ProjectSettings {
  file?: string;
  docs: (typeof DOCS_HOMES)[number];
  pr: { draft: boolean; merge?: MergeMethod; ship?: ShipMode };
  checks: { external: string[]; infraSignatures: string[] };
  gates: { afterMergeMain?: string; bootstrap?: string; perCommit?: string; ciTriage?: string };
  deploy?: DeploySetting;
  crew: CrewSetting;
  board: BoardSetting;
  cloud?: CloudSetting;
}

// Whether specs may join the board's shared record. Read from the default branch, so every tree agrees.
// `people`: the display names a card can be assigned to; an assignee is matched to one with `samePerson`.
export interface BoardSetting {
  record: boolean;
  people: string[];
}

// The standing go: how many sessions the overseer runs, and which gate kinds a worker passes itself.
export interface CrewSetting {
  workers: number;
  babysitters: number;
  selfApprove: GateKind[];
}

// `ready`: a file of the project that is there once a machine in Claude's cloud can build it.
export interface CloudSetting { ready: string }

// Only infra deploys are babysat: a merged PR touching `paths` goes through the `gate` section.
export interface DeploySetting {
  paths: string[];
  gate: string;
}

export interface ParsedSettings {
  settings: ProjectSettings;
  problems: string[];
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  docs: "branch",
  pr: { draft: true },
  checks: { external: [], infraSignatures: [] },
  gates: {},
  crew: { workers: 3, babysitters: 2, selfApprove: [] },
  board: { record: false, people: [] },
};

const SWITCH = ["on", "off"] as const;

const SECTION_KEYS: Record<string, readonly string[]> = {
  pr: ["draft", "merge", "ship"],
  checks: ["external", "infra-signatures"],
  gates: ["after-merge-main", "bootstrap", "per-commit", "ci-triage"],
  deploy: ["paths", "gate"],
  crew: ["workers", "babysitters", "self-approve"],
  board: ["record", "people"],
  cloud: ["ready"],
};
const TOP_KEYS = new Set(["docs", ...Object.keys(SECTION_KEYS)]);

export function loadSettings(projectDir: string, runner: Runner = systemRunner): ProjectSettings {
  return readProjectSettings(projectDir, runner).settings;
}

// What origin's default branch says.
export function publishedSettings(docs: CommittedDocs): ParsedSettings {
  const text = docs.read(SETTINGS_FILE);
  return text === undefined ? { settings: hasFilePlans(docs.specs()) ? DEFAULT_SETTINGS : ON_THE_BOARD, problems: [] } : parseSettings(text);
}

function readProjectSettings(projectDir: string, runner: Runner): ParsedSettings {
  const file = join(projectDir, SETTINGS_FILE);
  const text = readTextIfExists(file);
  if (text === undefined) return { settings: projectDefaults(projectDir, runner), problems: [] };
  const { settings, problems } = parseSettings(text);
  return { settings: { ...settings, file }, problems };
}

const ON_THE_BOARD: ProjectSettings = { ...DEFAULT_SETTINGS, docs: "main", board: { record: true, people: [] } };

// Existing file plans keep their policy even when a project adds a remote.
function hasFilePlans(specs: readonly AnySpec[]): boolean {
  return specs.some((spec) => {
    const progress = docsOf(spec).read("progress.md");
    return progress !== undefined && !hasBoardBanner(progress);
  });
}

function projectDefaults(projectDir: string, runner: Runner): ProjectSettings {
  // A linked worktree uses a gitfile. A state directory alone is not a checkout.
  const metadata = join(projectDir, ".git");
  if (!existsSync(join(metadata, "config")) && !statSync(metadata, { throwIfNoEntry: false })?.isFile())
    return DEFAULT_SETTINGS;
  if (hasFilePlans(listSpecs(projectDir)) || !gitAt(projectDir, runner).out(["remote", "get-url", "origin"]).ok) return DEFAULT_SETTINGS;
  return ON_THE_BOARD;
}

export function parseSettings(text: string): ParsedSettings {
  const parsed = parseFrontmatter(text);
  if (parsed.kind === "none") return withProblem("settings.md has no frontmatter; put the settings between --- lines");
  if (parsed.kind === "invalid") return withProblem(parsed.error);

  const problems: string[] = [];
  const data = parsed.data;
  const section = (key: string) => sectionOf(data, key, problems);
  const pr = section("pr");
  const checks = section("checks");
  const gates = section("gates");
  const deploy = deploySetting(section("deploy"), data.deploy !== undefined, problems);
  const settings: ProjectSettings = {
    docs: oneOf(data.docs, DOCS_HOMES, "docs", problems) ?? DEFAULT_SETTINGS.docs,
    pr: {
      draft: draftFlag(pr.draft, problems),
      ...optional("merge", oneOf(pr.merge, MERGE_METHODS, "pr.merge", problems)),
      ...optional("ship", oneOf(pr.ship, SHIP_MODES, "pr.ship", problems)),
    },
    checks: {
      external: stringArray(checks.external, "checks.external", problems),
      infraSignatures: infraSignatures(checks["infra-signatures"], problems),
    },
    gates: {
      ...optional("afterMergeMain", gateName(gates["after-merge-main"], "gates.after-merge-main", problems)),
      ...optional("bootstrap", gateName(gates.bootstrap, "gates.bootstrap", problems)),
      ...optional("perCommit", gateName(gates["per-commit"], "gates.per-commit", problems)),
      ...optional("ciTriage", gateName(gates["ci-triage"], "gates.ci-triage", problems)),
    },
    ...optional("deploy", deploy),
    crew: crewSetting(section("crew"), problems),
    board: boardSetting(section("board"), problems),
    ...optional("cloud", cloudSetting(section("cloud"), problems)),
  };
  problems.push(...Object.keys(data).filter((key) => !TOP_KEYS.has(key)).map((key) => `unknown key: ${key}`));
  return { settings, problems };
}

export function describeSettings(settings: ProjectSettings): string {
  const { pr, checks, gates, deploy, crew } = settings;
  const defaultCaps = crew.workers === DEFAULT_SETTINGS.crew.workers && crew.babysitters === DEFAULT_SETTINGS.crew.babysitters;
  return [
    `docs on ${settings.docs}`,
    `PRs ${pr.draft ? "draft" : "ready"}`,
    pr.merge ? `merge ${pr.merge}` : "merge: ask the user",
    ...(pr.ship ? [`ship ${pr.ship}`] : []),
    ...(defaultCaps ? [] : [`crew ${crew.workers} workers, ${crew.babysitters} babysitters`]),
    ...(crew.selfApprove.length > 0 ? [`self-approve gates ${crew.selfApprove.join(", ")}`] : []),
    ...(checks.external.length > 0 ? [`external checks ${checks.external.join(", ")}`] : []),
    ...(checks.infraSignatures.length > 0 ? [`${checks.infraSignatures.length} infra ${checks.infraSignatures.length === 1 ? "signature" : "signatures"}`] : []),
    ...(gates.perCommit ? [`each commit: gate ${gates.perCommit}`] : []),
    ...(gates.afterMergeMain ? [`after merging main: gate ${gates.afterMergeMain}`] : []),
    ...(gates.bootstrap ? [`fresh worktree: gate ${gates.bootstrap}`] : []),
    ...(gates.ciTriage ? [`CI triage: gate ${gates.ciTriage}`] : []),
    ...(deploy ? [`deploy: gate ${deploy.gate} for ${deploy.paths.length} ${deploy.paths.length === 1 ? "path" : "paths"}`] : []),
    ...(settings.cloud ? [`cloud ready with ${settings.cloud.ready}`] : []),
    ...(settings.board.record ? ["board record on"] : []),
    ...(settings.board.people.length > 0 ? [`people ${settings.board.people.join(", ")}`] : []),
  ].join(" · ");
}

function infraSignatures(value: unknown, problems: string[]): string[] {
  const key = "checks.infra-signatures";
  const signatures = stringArray(value, key, problems, "Stripe sandbox unavailable:");
  const unusable = signatures.filter((text) => text.trim() === "" || text.includes("*"));
  if (unusable.length > 0) problems.push(`${key} takes plain text a log line contains, not blank or a * pattern: ${unusable.map((text) => JSON.stringify(text)).join(", ")}`);
  return signatures.filter((text) => !unusable.includes(text));
}

function deploySetting(section: FrontmatterData, present: boolean, problems: string[]): DeploySetting | undefined {
  const paths = stringArray(section.paths, "deploy.paths", problems);
  const gate = gateName(section.gate, "deploy.gate", problems);
  if (paths.length > 0 && gate) return { paths, gate };
  if (present) problems.push("deploy needs both paths and gate");
  return undefined;
}

// Words that aren't gate kinds are dropped here and reported as errors by the doctor.
export function selfApproveKinds(words: readonly string[]): { kinds: GateKind[]; unknown: string[] } {
  return { kinds: words.filter(isGateKind), unknown: words.filter((word) => !isGateKind(word)) };
}

function boardSetting(section: FrontmatterData, problems: string[]): BoardSetting {
  return { record: oneOf(section.record, SWITCH, "board.record", problems) === "on", people: stringArray(section.people, "board.people", problems) };
}

function cloudSetting({ ready }: FrontmatterData, problems: string[]): CloudSetting | undefined {
  if (typeof ready === "string" && ready.trim() && !isAbsolute(ready.trim())) return { ready: ready.trim() };
  if (ready !== undefined) problems.push("cloud.ready must name a file of this project");
  return undefined;
}

function crewSetting(section: FrontmatterData, problems: string[]): CrewSetting {
  const defaults = DEFAULT_SETTINGS.crew;
  return {
    workers: count(section.workers, "crew.workers", problems) ?? defaults.workers,
    babysitters: count(section.babysitters, "crew.babysitters", problems) ?? defaults.babysitters,
    selfApprove: selfApproveKinds(stringArray(section["self-approve"], "crew.self-approve", problems)).kinds,
  };
}


function sectionOf(data: FrontmatterData, key: string, problems: string[]): FrontmatterData {
  const value = data[key];
  if (value === undefined) return {};
  if (!isRecord(value)) {
    problems.push(`${key} must be a map, e.g. ${key}: { ${SECTION_KEYS[key]?.[0]}: <value> }`);
    return {};
  }
  const known = SECTION_KEYS[key] ?? [];
  problems.push(...Object.keys(value).filter((name) => !known.includes(name)).map((name) => `${key} has an unknown key: ${name}`));
  return value;
}


function draftFlag(value: unknown, problems: string[]): boolean {
  if (value === undefined) return DEFAULT_SETTINGS.pr.draft;
  if (typeof value === "boolean") return value;
  problems.push("pr.draft must be true or false");
  return DEFAULT_SETTINGS.pr.draft;
}


function gateName(value: unknown, key: string, problems: string[]): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  problems.push(`${key} must name a gates.md section`);
  return undefined;
}

function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

function withProblem(problem: string): ParsedSettings {
  return { settings: DEFAULT_SETTINGS, problems: [problem] };
}
