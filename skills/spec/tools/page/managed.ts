import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { boardMe, type RuntimeBoardInputs } from "../board/load";
import { buildRuntimeBoard } from "../board/runtime-board";
import { sessionBinding, type ManagedBoardDeps } from "../commands/managed-board";
import { planProblem } from "../commands/observe";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { planBanner } from "../plan/banner";
import { planExport } from "../plan/export";
import { readSpecPrDocs } from "../plan/pr-sync";
import { readWritablePlan } from "../plan/state-source";
import type { SpecPlanFiles } from "../plan/tidy";
import { RECORD_LAYOUT } from "../record/layout";
import { recordLayout, type RecordView } from "../record/view";
import { loadSettings } from "../playbook/settings";
import { sameSession } from "../runtime/identity";
import { writerSessionRefusal } from "../runtime/writer-state";
import { boardWriter } from "../sessions/board-writer";
import { isRecent } from "../sessions/list";
import { sameHost } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { ownerOf } from "../workspaces/owner";
import { buildPageWithSessions, type PageModel, type PageSession } from "./model";
import { pageSession } from "./sessions";

export type ManagedPageDeps = ManagedBoardDeps & Required<Pick<ManagedBoardDeps, "read">>;

export async function loadManagedPage(
  projectDir: string, { generation }: { generation: string }, deps: ManagedPageDeps,
): Promise<Result<PageModel>> {
  try {
    const { runner, inspectCandidate } = deps;
    const { own, installations } = structuredClone({ own: deps.own, installations: deps.installations });
    return await withWorkspaceLease<PageModel>(projectDir, runner, async (verifyLease) => {
      const writer = { projectDir, runner, own, installations, inspectCandidate, verifyLease };
      const boardSession = sessionBinding(writer, generation, deps);
      const initial = boardWriter({ boardSession, env: deps.env });
      if (initial.problem) return { ok: false, reason: initial.problem };
      const loaded = await deps.read();
      if (!loaded.ok) return loaded;
      const inputs = loaded.value;
      if (inputs.currentPath !== realpathSync(projectDir) || !sameHost(inputs.thisHost, hostname())) {
        return { ok: false, reason: "page observation belongs to another checkout or machine" };
      }
      if (!inputs.remoteDocuments) return { ok: false, reason: "page requires origin claim evidence" };
      const git = gitAt(projectDir, runner);
      const scope = { projectDir, sources: boardSession.sources, own, rollback: false };
      const missing = writerSessionRefusal(git, { ...scope, snapshot: inputs.snapshot });
      if (missing) return { ok: false, reason: missing };
      const problem = planProblem(inputs.plans, [...inputs.states.values()].map(({ spec }) => spec));
      if (problem) return { ok: false, reason: problem };
      const now = deps.now();
      const board = buildRuntimeBoard(inputs, now, boardMe(projectDir, runner), own);
      const context = { people: loadSettings(projectDir).board.people, now };
      const model = buildPageWithSessions(inputs, board, context, managedPageSessions(inputs, now));
      const fresh = await deps.refreshSessions();
      if (!fresh.ok) return fresh;
      const changed = writerSessionRefusal(git, { ...scope, snapshot: fresh.value });
      if (changed) return { ok: false, reason: changed };
      const held = boardSession.verifyLease();
      return held.ok ? { ok: true, value: model } : held;
    });
  } catch {
    return { ok: false, reason: "cannot verify the current page observation" };
  }
}

export function managedPageSessions(inputs: RuntimeBoardInputs, now: Date): PageSession[] {
  return inputs.sessionDocs.flatMap((doc) => {
    if (!isRecent(doc, now)) return [];
    const local = sameHost(doc.host, inputs.thisHost);
    if (local) {
      const session = inputs.snapshot.sessions.find(({ ref }) => sameSession(ref, doc.ref));
      if (!session || !ownerOf(session.cwd, inputs.worktreePaths)) return [];
    }
    const matches = inputs.claims.filter((held) => {
      if (held.claim.spec !== doc.spec || !sameSession(held.claim.ref, doc.ref)) return false;
      if (held.status !== "remote") return local && held.status === "live";
      return !local && sameHost(held.holder.host, doc.host) && held.holder.user === doc.who;
    });
    return [pageSession(doc, matches.length === 1 ? matches[0]?.claim.phase : undefined, now)];
  });
}

export interface LocalPageFiles {
  spec: string;
  files?: SpecPlanFiles;
  frozen?: string;
}

export function localPageEvidence(view: RecordView, { spec, files, frozen }: LocalPageFiles) {
  const plan = readWritablePlan(view, spec);
  if (view.tip.kind !== "at" || recordLayout(view) !== RECORD_LAYOUT || plan?.spec.layout !== RECORD_LAYOUT) return null;
  const recordedPrs = readSpecPrDocs(view, spec);
  if (!files) return { spec, recordedPrs, export: null };
  const preview = planExport(plan, files, false, frozen);
  const changed = preview.files.map(file => file.pointer);
  if (!changed.includes("progress.md") && planBanner(files.progress, plan.spec.joinedAt.slice(0, 10)).kind === "write")
    changed.unshift("progress.md");
  return { spec, recordedPrs, export: { changed, missing: preview.missing } };
}
