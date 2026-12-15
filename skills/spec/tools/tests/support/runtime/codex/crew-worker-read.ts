import { lstatSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../../../board/load";
import { parseFrontmatter } from "../../../../core/frontmatter";
import { sectionLines } from "../../../../core/markdown-sections";
import type { Result } from "../../../../core/result";
import type { Runner } from "../../../../core/run";
import { listRunFiles } from "../../../../crew/deps";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import { parseRunFile } from "../../../../crew/run-state";
import type { WorkerRun } from "../../../../crew/worker-authority";
import { launchLayout, observedLayout } from "../../../../launch/published";
import type { VerifyLease } from "../../../../workspaces/coordination";
import { sameSession, sameSource } from "../../../../runtime/identity";
import type { Controller, CrewEntryPorts } from "./crew-entry-control";
import { currentCheckout } from "../../../../runtime/codex/terminal-proof";
import type { DelegationEvidence, DelegationProfile } from "./worker-qualification";
import type { WorkerPublication } from "./worker-publication";

type PublishedCheckout = Pick<WorkerPublication, "head" | "group">;
type Sample = Extract<Awaited<ReturnType<CrewEntryPorts["read"]>>, { ok: true }>["value"];

export interface CrewWorkerAuthority {
  delegation?: DelegationEvidence;
  runtime?: Pick<DelegationProfile, "cliVersion" | "appServerVersion">;
  sharedMachineDir: string;
  read(sample: string, verify: VerifyLease, publication?: WorkerPublication): Promise<Result<Pick<Sample,
    "sample" | "exclusive" | "controllers" | "coverage" | "legacy" | "otherRepositoryReservations" | "held" | "version" | "noLaunch">
    & { registry: NonNullable<Sample["registry"]> }>>;
}

export const pending = { ok: false, reason: "Crew worker authority pending. Preserve the slot and reconcile before retrying." } as const;

export function singleRun(cwd: string, runner: Runner, spec: string | null) {
  const files = listRunFiles(cwd, runner);
  if (!files.ok || files.value.length !== 1) return;
  const file = files.value[0];
  if (!file || (file.spec ?? null) !== spec || !lstatSync(file.store.path).isFile() || realpathSync(file.store.path) !== file.store.path) return;
  const text = file.store.read();
  if (!text) return;
  const parsed = parseFrontmatter(text);
  const run = parseRunFile(text);
  if (parsed.kind !== "ok" || "overseer" in parsed.data || (run.spec ?? null) !== spec || (spec === null && "spec" in parsed.data) || (run.state !== "running" && run.state !== "paused")
    || !run.runner || parsed.data.workers !== run.caps.workers || parsed.data.babysitters !== run.caps.babysitters
    || text.split("\n").filter(line => line.trim() === "## Launched").length !== 1 || sectionLines(text, "Launched").length) return;
  const version = Bun.CryptoHasher.hash("sha256", text, "hex");
  if (run.state === "running") return { run, version };
  const original = text.replace(/^state: paused$/m, "state: running");
  if (original !== text) return { run, version, originalVersion: Bun.CryptoHasher.hash("sha256", original, "hex") };
}

export function workerCheckout(cwd: string, runner: Runner, choice: ManagedChoice,
  installation: Controller["installation"], inputs: RuntimeBoardInputs, publication?: PublishedCheckout, observation?: "held") {
  const { target } = choice;
  if (target.kind !== "execute") return;
  const assignment = publication ? { ...choice.assignment, head: publication.head } : choice.assignment;
  const { path, branch, head } = assignment;
  const { spec, id } = target;
  const tree = inputs.worktrees.filter(t => t.path === path || t.branch === branch);
  if (tree.length !== 1 || tree[0]?.path !== path || tree[0].branch !== branch || tree[0].head !== head
    || tree[0].isMain || tree[0].locked || tree[0].detached || tree[0].prunable || realpathSync(path) !== path) return;
  // A finished phase cannot be launched again. Validate its existing group
  // only for a verified publication, keeping the launch check unchanged.
  const layoutOf = observation === "held" && !publication ? observedLayout : launchLayout;
  const layout = layoutOf(path, inputs.plans, spec, publication ? { group: publication.group } : id);
  if (!layout.ok) return;
  const lane = [...layout.value.layout.groups].find(([, value]) => value.branch === branch);
  if (!lane || (publication && (publication.group !== lane[0] || !lane[1].phases.some(p => p.id === id)))) return;
  const [group] = lane;
  const clean = currentCheckout(cwd, {
    cwd: path, branch, commit: head, installation, mode: "execute", spec, phase: id, group,
  }, runner);
  return { assignment, clean, checkout: layout.value.layout };
}

export interface WorkerWorld {
  executionShipInBrief?: true;
  board(): Promise<Result<RuntimeBoardInputs>>;
  projectShip(): Sample["projectShip"];
  checkout(inputs: RuntimeBoardInputs, publication?: PublishedCheckout): Promise<Sample["checkouts"][number] | undefined>;
  run(): ReturnType<typeof singleRun>;
}

export function crewWorkerReader(controller: Controller, spec: string | null, authority: CrewWorkerAuthority, world: WorkerWorld,
  evidence?: WorkerPublication | { restart: WorkerPublication }) {
  const restarted = evidence && "restart" in evidence;
  const publication = restarted ? evidence.restart : evidence;
  return crewBoardReader(controller, spec, authority, {
    run: () => world.run(), board: () => world.board(), projectShip: () => world.projectShip(),
    executionShipInBrief: world.executionShipInBrief,
    async checkouts(inputs) {
      const checkout = await world.checkout(inputs, publication && { head: publication.head, group: publication.group });
      return checkout && [checkout];
    }, publication, restarted,
  });
}

interface BoardWorld extends Omit<WorkerWorld, "checkout"> {
  checkouts(inputs: RuntimeBoardInputs): Promise<Sample["checkouts"] | undefined>;
  publication?: WorkerPublication;
  restarted?: boolean;
}

export function crewBoardReader(controller: Controller, spec: string | null, authority: CrewWorkerAuthority, world: BoardWorld) {
  const { publication, restarted } = world;
  let pin: { current: WorkerRun; version: string } | undefined;
  const read: CrewEntryPorts["read"] = async (nonce, verify) => {
    const before = world.run();
    if (!before || !verify().ok) return pending;
    const board = await world.board();
    if (!board.ok || !verify().ok) return pending;
    const inputs = board.value;
    if (controller.exclusive) {
      const { snapshot } = inputs;
      if (!controller.exclusive.current() || snapshot.coverage.length !== 1 || snapshot.coverage[0]?.state !== "complete"
        || !sameSource(snapshot.coverage[0].source, controller.owner.session.source)) return pending;
    }
    const { record, pending: queued } = inputs.plans;
    const callers = inputs.snapshot.sessions.filter(row => sameSession(row.ref, controller.owner.session));
    const caller = callers[0];
    if (queued !== 0 || record.kind !== "read" || !record.live || record.view.tip.kind !== "at"
      || inputs.currentPath !== controller.cwd || !inputs.remoteDocuments
      || inputs.snapshot.coverage.some(row => row.state !== "complete")
      || !inputs.snapshot.coverage.some(row => sameSource(row.source, controller.owner.session.source) && row.state === "complete")
      || callers.length !== 1 || caller?.cwd !== controller.cwd || caller.status !== "busy"
      || caller.attention || caller.parent || caller.continuation) return pending;

    if (publication && record.view.tip.sha !== publication.tip) return pending;
    const checkouts = await world.checkouts(inputs);
    if (!checkouts || !verify().ok) return pending;
    const observed = await authority.read(nonce, verify, restarted ? undefined : publication);
    if (!observed.ok) return observed;
    if (controller.exclusive && (!observed.value.exclusive?.current() || !controller.exclusive.current())) return pending;
    if (publication && !publication.current()) return pending;
    const { controllers, registry, version, coverage, legacy, otherRepositoryReservations, held, noLaunch } = observed.value;
    const [current] = controllers;
    const { run } = before;
    if (registry.tip !== record.view.tip.sha || observed.value.sample !== nonce || coverage !== "complete" || noLaunch || !Array.isArray(held)
      || version !== before.version || controllers.length !== 1 || !current || current.spec !== spec
      || (controller.enrolled && !controller.enrolled(current))
      || current.repository !== controller.common || current.runner !== run.runner || current.runner !== controller.owner.user
      || !isDeepStrictEqual(current.owner, controller.owner) || !isDeepStrictEqual(before, world.run()) || !verify().ok) return pending;
    pin ??= structuredClone({ current, version });
    if (!isDeepStrictEqual(pin, { current, version })) return pending;
    return { ok: true, value: {
      sample: nonce, exclusive: observed.value.exclusive, controllers, registry, version, current, coverage, legacy, otherRepositoryReservations, held,
      caller: controller.owner, run, caps: run.caps, state: run.state === "paused" ? "paused" : "running", otherRuns: [], inputs, now: new Date(),
      executionShipInBrief: world.executionShipInBrief, projectShip: world.projectShip(), installations: [controller.installation], checkouts,
    } };
  };
  return read;
}
