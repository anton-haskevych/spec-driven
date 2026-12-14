import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { runtimeHolderName } from "../board/runtime-flight";
import { withBoardLines } from "../commands/context";
import { doctorReport } from "../commands/doctor";
import { neighborhoodReport } from "../commands/graph";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { committedDocuments, managedPickup, type Pickup, type PickupRequest, type PreparePickup } from "../commands/managed-pickup";
import { gitAt, type Git } from "../core/git";
import type { Result } from "../core/result";
import { diskReader, type PhaseState, type SpecState } from "../core/spec-state";
import { loadProjectLessons, parseLesson } from "../lessons/project-ledger";
import { hasFinishedStatus } from "../graph/nodes";
import { parsePlaybook, playbooksForGuide } from "../playbook/playbooks";
import { describeSettings, loadSettings, parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { readySet } from "../ready/ready-set";
import { specsInFlight } from "./held-phases";
import { executePack, resumePack, type PackInput } from "./packs";
import { projectGuidance } from "./project-guidance";
import { loadPackReferences } from "./references";
import { exactPhase } from "./select-phase";

export type ManagedPack = Pickup & { pack: string };
type PinnedPlan = { head: string; state: SpecState; phase: PhaseState };

function verifiedGuidance(git: Git, cwd: string, { head, state, phase }: PinnedPlan, execute: boolean) {
  const { dir } = state.spec;
  const read = diskReader(dir);
  const references = execute ? loadPackReferences(read) : undefined;
  const guide = references?.instructions.text ?? read("CLAUDE.md");
  const selected = playbooksForGuide(cwd, guide, phase.playbook);
  const lessons = execute ? loadProjectLessons(cwd) : [];
  const settings = loadSettings(cwd);
  const files = [relative(cwd, join(dir, "CLAUDE.md")), ...selected.playbooks.map(book => relative(cwd, book.file)),
    ...lessons.map(lesson => relative(cwd, lesson.file))];
  if (settings.file) files.push(SETTINGS_FILE);
  if (references) {
    for (const ref of [references.ledgerIndex, references.codeMap, ...references.stable]) {
      if (ref.text !== undefined) files.push(relative(cwd, join(dir, ref.name)));
    }
  }
  const docs = committedDocuments(git, cwd, head, files);
  if (!docs) return;
  const fromSpec = (name: string) => docs.get(relative(cwd, join(dir, name)));
  if (guide !== fromSpec("CLAUDE.md") || (references && !isDeepStrictEqual(references, loadPackReferences(fromSpec)))) return;
  if (settings.file && !isDeepStrictEqual(settings, { ...parseSettings(docs.get(SETTINGS_FILE)!).settings, file: settings.file })) return;
  for (const book of selected.playbooks) {
    if (!isDeepStrictEqual(book, parsePlaybook(book.file, book.name, docs.get(relative(cwd, book.file))!))) return;
  }
  for (const lesson of lessons) {
    if (!isDeepStrictEqual(lesson, parseLesson(lesson.file, lesson.name, docs.get(relative(cwd, lesson.file))!))) return;
  }
  return { references, selected, lessons, settings };
}

function render(
  pickup: Pickup, plan: PinnedPlan, inputs: RuntimeBoardInputs, deps: OwnershipDeps,
): string | undefined {
  const { state, phase } = plan;
  const { currentPath: cwd, plans, nodes, claimsByPhase } = inputs;
  const { spec } = state;
  const execute = pickup.kind === "ready";
  const held = new Map([...claimsByPhase].map(([key, row]) => [key, runtimeHolderName(row)]));
  const guidance = verifiedGuidance(gitAt(cwd, deps.runner), cwd, plan, execute);
  if (!guidance) return;
  const { references, selected, lessons, settings } = guidance;
  const branchOnly = inputs.workspaces.find((tree) => tree.path === cwd)?.branchOnly;
  const graph = branchOnly?.size ? new Map([...nodes, ...branchOnly]) : nodes;
  const node = graph.get(spec.name);
  const input: PackInput = {
    lifecycle: node?.status ? { status: node.status, stopped: node.status === "paused" || hasFinishedStatus(node) } : undefined,
    stale: node?.meta.stale,
    state, held, managedPhase: phase.id, ready: readySet(state, nodes),
    relations: neighborhoodReport(graph, spec.name, cwd, specsInFlight(held, spec.name)),
    ...selected,
    settings: settings.file ? `Settings: ${describeSettings(settings)}` : undefined,
    doctor: execute ? doctorReport(cwd, spec.name, deps.runner, { plans, readOnlyBoard: true })
      .split("\n").slice(0, 6).join("\n") : "Deferred until execution.",
    lessons,
  };
  const body = execute && references ? [
    "Use the verified shared entry for this phase. Check ownership before edits and retain existing approval gates.",
    projectGuidance(relative(cwd, spec.dir), (path) => existsSync(join(cwd, path))),
    executePack(input, phase, pickup.mode === "execute" ? "explicit request" : "confirmed resume", references),
  ] : [
    `Stage A for Phase ${phase.id}. Stop after orientation. No edits, claims or publication.`,
    ...(pickup.after ? [`First start of phase ${phase.id}. The published plan shows phase ${pickup.after.phase} is complete. This phase has no prior note.`] : []),
    pickup.kind === "orientation" && pickup.syncRequired ? `Explain the prerequisite without performing it. ${pickup.syncRequired}`
      : "Wait for separate confirmation of this phase before Stage B.",
    resumePack(input),
  ];
  const content = withBoardLines(plans, spec, body.join("\n\n"), { observer: deps.own, now: () => new Date(deps.now()) });
  return `<spec-pack spec="${spec.name}" mode="${execute ? "execute" : "resume"}">\n${content}\n</spec-pack>`;
}

export async function managedPack(
  cwd: string, request: PickupRequest, deps: OwnershipDeps, prepare?: PreparePickup,
): Promise<Result<ManagedPack>> {
  let pack: string | undefined;
  const { head } = request;
  const result = await managedPickup(cwd, request, deps, (pickup, plan, inputs) => {
    const { state, phase } = plan;
    if (state.spec.name !== request.spec || exactPhase(state.phases, request.phase) !== phase) return;
    pack = render(pickup, { ...plan, head }, inputs, deps);
    if (pack) prepare?.(pickup, plan, inputs);
  });
  if (!result.ok) return result;
  if (!pack) return { ok: false, reason: "cannot verify the requested phase or its committed guidance, refresh pickup" };
  return { ok: true, value: { ...result.value, pack } };
}
