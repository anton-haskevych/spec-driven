import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { sameSession, sameSource } from "../identity";
import { LOCAL_CODEX as SOURCE, type SessionRef } from "../sessions";
import type { CodexEntryDeps } from "./entry";
import type { ProbeReport } from "./probe";

export async function verifyCodexSession(cwd: string, own: SessionRef, deps: CodexEntryDeps, project?: string): Promise<Result<ProbeReport>> {
  const native = await deps.observe({ source: SOURCE, mode: "local-daemon", threadId: own.id, cwd, ...(project && { desktopProject: project }) });
  if (native.discovery.state !== "observed") return { ok: false, reason: native.discovery.reason };
  if (native.discovery.capability !== "session-discovery" || !sameSource(native.discovery.source, SOURCE)) {
    return { ok: false, reason: "configured native discovery source required" };
  }
  const observed = native.snapshot.sessions.find((session) => sameSession(session.ref, own));
  const coverage = native.snapshot.coverage[0];
  if (native.desktopProject && (!project || (native.desktopProject !== cwd &&
    (native.desktopProject !== project || !relatedCheckout(project, cwd, deps))))) {
    return { ok: false, reason: "Desktop execution requires the original project and a related exclusive clone" };
  }
  if (observed?.cwd !== (native.desktopProject ?? cwd) || native.snapshot.coverage.length !== 1 || coverage?.state !== "complete" || !sameSource(coverage.source, SOURCE)) {
    return { ok: false, reason: "initiating native ID/cwd and complete source coverage required" };
  }
  return { ok: true, value: native };
}

function relatedCheckout(project: string, cwd: string, deps: CodexEntryDeps) {
  if (process.cwd() !== cwd || realpathSync.native(project) !== project) return false;
  const source = gitAt(project, deps.runner);
  const root = source.out(["rev-parse", "--show-toplevel"]);
  if (!root.ok || root.value !== project) return false;
  const parent = gitCommonDir(source), child = gitCommonDir(gitAt(cwd, deps.runner));
  if (parent.ok && child.ok && parent.value === child.value) return true;
  const head = source.out(["rev-parse", "--verify", "HEAD"]);
  return head.ok &&
    gitAt(cwd, deps.runner).run(["merge-base", "--is-ancestor", head.value, "HEAD"]).code === 0;
}
