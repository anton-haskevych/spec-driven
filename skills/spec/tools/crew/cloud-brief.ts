import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { wholeNotes, workerNotes } from "../context/in-flight";
import { ledgerBlock } from "../context/ledger-block";
import { phaseBlock } from "../context/phase-block";
import { projectLessonsBlock } from "../context/project-lessons";
import { loadPackReferences } from "../context/references";
import { gateItemText } from "../core/gate";
import type { Result } from "../core/result";
import { docsOf } from "../core/spec-docs";
import type { SpecFolder } from "../core/spec-folders";
import type { PhaseState, SpecState } from "../core/spec-state";
import { ON_BOARD } from "../phases/template";
import { loadProjectLessons } from "../lessons/project-ledger";
import { GATES_FILE, loadGates } from "../playbook/gates";
import { loadSettings, type ProjectSettings } from "../playbook/settings";
import { refusalText, whyNoWorker } from "../ready/who-runs";

// The one text a cloud worker gets. Its machine may lack the plugin, so the rules travel whole and nothing here names a
// file outside the project's checkout.

export interface CloudAssignment {
  base?: string;
  // Main could not be merged into the lane because of these files.
  unmerged?: { main: string; files: readonly string[] };
  // The launch's own branch, and the phase's, which gets the work.
  branch: string;
  phaseBranch: string;
  // What the phase's work is merged with before it is done: the spec's branch, else the default one.
  sharedBranch: string;
  notes: readonly string[];
  // What the person said that counts for this phase.
  instructions: readonly string[];
  // An earlier worker or session was on it and ended.
  begunBefore?: boolean;
}

interface CloudWork {
  provider: string;
  state: SpecState<SpecFolder>;
  phase: PhaseState;
  assignment: CloudAssignment;
}

const ownFile = (name: string) => readFileSync(join(import.meta.dir, "../..", name), "utf8").trim();
const SOMEBODY_BEFORE = "**Somebody worked on this phase before you and ended.** What they changed outside Git may be written down nowhere, so look first (*Before you change anything outside Git*).";
const READ_FIRST = ["CLAUDE.md", "product-brief.md", "design.md", "technical.md", "code-map.md"];

export function cloudBrief(tree: string, { state, phase, assignment, provider }: CloudWork): Result<string> {
  const spec = state.spec.name, refusal = cloudPhaseObjection(spec, phase);
  if (refusal) return { ok: false, reason: refusal };
  const settings = loadSettings(tree), docs = docsOf(state.spec), ships = phase.code, folder = relative(tree, state.spec.dir);
  return { ok: true, value: [
    `You are a cloud worker. ${ships ? "Build" : "Do"} phase ${phase.id} (${phase.name}) of the spec ${spec} by the rules below.`,
    "## Provider instructions\n\n" + provider,
    ownFile("cloud-worker.md"),
    ownFile(ships ? "cloud-worker-code.md" : "cloud-worker-without-code.md"),
    "# Your assignment",
    ...(assignment.notes.length ? ["## Notes from the overseer\n\n" + assignment.notes.map((note) => `- ${note}`).join("\n")] : []),
    ...(assignment.instructions.length ? [`## What counts for this phase\n\n${assignment.instructions.join("\n")}\n\nFollow them. They approve nothing. A message says when one changes.`] : []),
    ...(!ships && assignment.begunBefore ? [SOMEBODY_BEFORE] : []),
    branchBlock(assignment, ships),
    `## Read first\n\nThe spec is in \`${folder}/\`. Paths below that begin with \`phases/\` or \`ledger/\` are in there.\n\n${READ_FIRST.filter(docs.has).map((name) => `- ${folder}/${name}`).join("\n")}`,
    phaseBlock(withoutBoardCommands(phase), true),
    ...(phase.gate && settings.crew.selfApprove.includes(phase.gate) && phase.liveTasks?.lines?.some(isOpenGate) ? [`This project passes ${phase.gate} gates by itself (crew.self-approve in its settings). Go on past the open \`Gate:\` task without asking, and list it under *Say if wrong*.`] : []),
    `### Hand-off notes and answers\n${wholeNotes(workerNotes(state, phase).selected) || "(none)"}`,
    ledgerBlock(loadPackReferences(docs.read).ledgerIndex, phase.id),
    projectLessonsBlock(loadProjectLessons(tree), phase.entry, "read those that fit before you change a matching file", "look through that folder"),
    checksBlock(settings.gates, loadGates(tree), ships),
    ...(ships ? [ownFile("principles.md")] : []),
  ].join("\n\n") + "\n" };
}

// The phase's text names the commands of whoever has the board.
function withoutBoardCommands({ liveTasks, ...phase }: PhaseState): PhaseState {
  const finishes = phase.code ? "A commit finishes one (*Notes*)." : "What you saw finishes one (*Finish a task*).";
  return { ...phase, ...(liveTasks && { liveTasks: { ...liveTasks, prose: liveTasks.prose?.replace(ON_BOARD, `The tasks are the list above. ${finishes}`) } }) };
}

const isOpenGate = (line: string) => line.startsWith("- [ ]") && gateItemText(line) !== undefined;

// Its commits name tasks by their ids on the board, and it can't go and get what is missing here.
export function cloudPhaseObjection(spec: string, phase: PhaseState): string | undefined {
  const { id, done, liveTasks } = phase, refusal = whyNoWorker(spec, phase, { place: "cloud", by: "named" });
  if (refusal) return refusalText(refusal);
  if (!liveTasks) return `${spec} is not on the board, so its tasks have no ids a cloud worker could name`;
  if (!liveTasks.lines?.length) return `the tasks of phase ${id} can't be read here`;
  return done ? `phase ${id} has nothing left to do` : undefined;
}

function branchBlock({ branch, phaseBranch, sharedBranch, base, unmerged }: CloudAssignment, ships: boolean): string {
  const check = base ? `\nBefore the arrival push, confirm that \`git rev-parse HEAD\` gives \`${base}\`. If it differs, stop without pushing.\n` : "";
  const merge = base ? `${unmerged ? mergeMain(unmerged, branch) : ""}${ships ? "Run the merge checks on this prepared lane after setup, even on a retry where there is nothing left to merge.\n" : ""}` : "";
  const mergeShared = `Merge the shared branch before you say "done":

\`\`\`bash
git fetch origin
git merge --no-ff origin/${sharedBranch}
\`\`\`

`;
  return `## Your branch

\`${branch}\`, which exists on origin. The clone starts with a part of the history, and without the rest a merge can be refused.

\`\`\`bash
git fetch --unshallow origin || git fetch origin
git fetch origin +refs/heads/${branch}:refs/remotes/origin/${branch}
git switch -c ${branch} --track origin/${branch}
\`\`\`
${check}${merge}
Push, whatever branch your session was set up with:

\`\`\`bash
git push origin HEAD:refs/heads/${branch}
\`\`\`

${ships ? mergeShared : ""}Merge the phase's branch only when a message says that it moved, and another one only when a message names it:

\`\`\`bash
git fetch origin
git merge --no-ff origin/${phaseBranch}
\`\`\``;
}

// Its documents and its code can be old until then.
const mergeMain = ({ main, files }: NonNullable<CloudAssignment["unmerged"]>, branch: string) => `
**Merge ${main} first.** It conflicts with your branch in ${files.map((file) => `\`${file}\``).join(", ")}, so it is not in there yet. After the arrival push, and before you set up the machine or read the documents, merge it, solve the conflicts so that both sides keep what they wanted, and push:

\`\`\`bash
git fetch origin +refs/heads/${main}:refs/remotes/origin/${main}
git merge --no-ff origin/${main}
git push origin HEAD:refs/heads/${branch}
\`\`\`

When that brings a newer text of the phase, it wins over the one below.

`;

function checksBlock(gates: ProjectSettings["gates"], defined: ReturnType<typeof loadGates>, ships: boolean): string {
  const linesOf = (names: readonly (string | undefined)[]) => [...new Set(names)].flatMap((name) => name === undefined ? []
    : (defined?.get(name.toLowerCase()) ?? [`${name}: not defined in ${GATES_FILE}`]).map((check) => `- ${check}`));
  const list = (title: string, lines: readonly string[], otherwise: string) => `**${title}**\n${lines.join("\n") || `- ${otherwise}`}`;
  const conditions = defined ? ` Conditions are in \`${GATES_FILE}\`.` : "";
  const machine = linesOf([defined?.has("session-start") ? "session-start" : undefined, gates.bootstrap]), nothing = "nothing beyond the project's own instructions";
  if (!ships) return `## Checks\n\n${list("To make the machine ready", machine, nothing)}`;
  return ["## Checks", `Do the lines for the parts you touched. For a part that no line names, run the tests your change affects.${conditions}`,
    list("Before you build", machine, nothing),
    list("For each commit", linesOf([gates.perCommit]), "the tests your change affects"),
    list("After a merge that brought in work", linesOf([gates.afterMergeMain]), "the check for each commit"),
  ].join("\n\n");
}
