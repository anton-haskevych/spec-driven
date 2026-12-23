import { digest } from "../core/digest";
import { numberField, parseFrontmatter, stringField } from "../core/frontmatter";
import { setFrontmatterLine } from "../core/frontmatter-patch";
import { DEFAULT_SETTINGS } from "../playbook/settings";
import { childLines, sectionLines, withSection } from "../core/markdown-sections";

// `<git-common-dir>/spec-board/crew/run.md` (or `run-<spec>.md`), written only by the overseer (crew-brief.md → Run file).
// Writers replace one section and leave the rest byte-identical, so nothing is hand-edited twice.

export const SPEC_RUN_FILE = /^run-(.+)\.md$/;
export const LOG_LINES = 30;
export const DEFAULT_CAPS: Caps = { workers: DEFAULT_SETTINGS.crew.workers, babysitters: DEFAULT_SETTINGS.crew.babysitters };

export interface Caps {
  workers: number;
  babysitters: number;
}

export interface LaunchedEntry {
  id: string;
  title: string;
  at: string;
}

export interface OpenQuestion {
  id: string;
  spec: string;
  phase: string;
}

export interface RunFile {
  // Set on a crew that runs one spec (`run-<spec>.md`); the whole-board run has none.
  spec?: string;
  overseer?: string;
  transferred?: true;
  handedOff?: true;
  controllerRevision?: string;
  controllerMachine?: string;
  // What the reservations of this run are signed with. It stays when another session or app takes the run over.
  identity?: string;
  // Who the crew works for (`runnerName` at crew start): it picks and launches only their work and shared work.
  runner?: string;
  state?: string;
  caps: Caps;
  launched: LaunchedEntry[];
  unanswered: OpenQuestion[];
}

export interface NewRun {
  spec?: string;
  overseer: string;
  runner: string;
  started: string;
  caps: Caps;
  cli?: string;
}

const LAUNCHED = /^- (\S+) · (.+) · (\S+)$/;
const QUESTION = /^- \[(\w+)\] (\S+) (\S+) · /;
const ANSWER = /^\s+- answer /;

export const CODEX_RUN = "codex";

// How versions before 2.100 signed a run: by app for a Codex overseer, else by the first Claude overseer.
const derivedIdentity = (overseer: string, first = overseer) => overseer.startsWith("codex-") ? CODEX_RUN : first;

export function parseRunFile(text: string): RunFile {
  const parsed = parseFrontmatter(text);
  const data = parsed.kind === "ok" ? parsed.data : {};
  const spec = stringField(data, "spec");
  const overseer = stringField(data, "overseer");
  const runner = stringField(data, "runner");
  const state = stringField(data, "state");
  const revision = stringField(data, "controller-revision");
  const identity = overseer && (stringField(data, "run-identity") ?? derivedIdentity(overseer, stringField(data, "generation-owner")));
  return {
    ...(spec ? { spec } : {}),
    ...(overseer ? { overseer } : {}),
    ...(revision?.startsWith("moved-") && { transferred: true as const }),
    ...(revision?.startsWith("handoff-") && { handedOff: true as const }),
    ...(revision && { controllerRevision: revision }),
    ...(stringField(data, "controller-machine") && { controllerMachine: stringField(data, "controller-machine") }),
    ...(identity && { identity }),
    ...(runner ? { runner } : {}),
    ...(state ? { state } : {}),
    caps: { workers: numberField(data, "workers") ?? DEFAULT_CAPS.workers, babysitters: numberField(data, "babysitters") ?? DEFAULT_CAPS.babysitters },
    launched: sectionLines(text, "Launched").flatMap(launchedEntry),
    unanswered: unansweredQuestions(sectionLines(text, "Questions")),
  };
}

export function newRunFile(run: NewRun): string {
  return renderRun(run);
}

function renderRun({ spec, overseer, runner, started, caps, cli }: Omit<NewRun, "overseer"> & { overseer?: string }): string {
  const frontmatter = [
    ...(spec ? [`spec: ${spec}`] : []),
    ...(overseer === undefined ? [] : [`overseer: ${overseer}`]),
    `runner: ${runner}`, `started: ${started}`, "state: running",
    `workers: ${caps.workers}`, `babysitters: ${caps.babysitters}`,
    ...(cli ? [`cli: ${cli}`] : []),
  ];
  return ["---", ...frontmatter, "---", "", "## Launched", "", "## Questions", "", "## Stood down", "", "## Log", ""].join("\n");
}

export function controllerToken(text: string, effective?: string) {
  const { spec, overseer, controllerRevision, controllerMachine } = parseRunFile(text);
  const parsed = parseFrontmatter(text);
  const started = parsed.kind === "ok" && stringField(parsed.data, "started");
  return digest([spec, started, overseer, effective ?? overseer, controllerMachine, controllerRevision]);
}

const INSPECTED = "Inspected plan";

export function inspectionIn(text: string): { reader: string; note?: string } {
  const note = sectionLines(text, INSPECTED).join("\n");
  return { reader: controllerToken(text), ...(note && { note }) };
}

export const withInspection = (text: string, note: string) => withSection(text, INSPECTED, note.split("\n"));

export function transferOwner(text: string, owner: string, machine: string) {
  const moved = withOverseer(text, owner);
  return stampController(moved, owner, machine, moved === text ? "initial" : "moved");
}

export function handOffController(text: string, owner: string, machine: string) {
  return stampController(withState(text, "stood-down"), owner, machine, "handoff");
}

function stampController(text: string, owner: string, machine: string, action: "initial" | "moved" | "handoff") {
  const revision = setFrontmatterLine(text, "controller-revision", action + "-" + crypto.randomUUID());
  if (revision.kind !== "ok") return;
  const updated = setFrontmatterLine(revision.text, "controller-machine", machine);
  if (updated.kind === "ok" && parseRunFile(updated.text).overseer === owner) return updated.text;
}

export function withOverseer(text: string, overseer: string): string {
  const { overseer: prior, identity } = parseRunFile(text);
  if (prior && prior !== overseer && !prior.startsWith("codex-") && !/^generation-owner:/m.test(text)) {
    const pinned = setFrontmatterLine(text, "generation-owner", prior);
    if (pinned.kind === "ok") text = pinned.text;
  }
  const patched = setFrontmatterLine(text, "overseer", overseer);
  if (patched.kind !== "ok") return text;
  if (!identity || parseRunFile(patched.text).identity === identity) return patched.text;
  const kept = setFrontmatterLine(patched.text, "run-identity", identity);
  return kept.kind === "ok" ? kept.text : text;
}

export function withState(text: string, state: string): string {
  const patched = setFrontmatterLine(text, "state", state);
  return patched.kind === "ok" ? patched.text : text;
}

export function withLaunched(text: string, entries: readonly LaunchedEntry[]): string {
  return withSection(text, "Launched", entries.map((entry) => `- ${entry.id} · ${entry.title} · ${entry.at}`));
}

export function withLog(text: string, lines: readonly string[]): string {
  const log = [...sectionLines(text, "Log"), ...lines.map((line) => `- ${line}`)];
  return withSection(text, "Log", log.slice(-LOG_LINES));
}

function launchedEntry(line: string): LaunchedEntry[] {
  const match = LAUNCHED.exec(line);
  return match?.[1] && match[2] && match[3] ? [{ id: match[1], title: match[2], at: match[3] }] : [];
}

function unansweredQuestions(lines: readonly string[]): OpenQuestion[] {
  return lines.flatMap((line, index) => {
    const match = QUESTION.exec(line);
    if (!match?.[1] || !match[2] || !match[3]) return [];
    return childLines(lines, index).some((child) => ANSWER.test(child)) ? [] : [{ id: match[1], spec: match[2], phase: match[3] }];
  });
}
