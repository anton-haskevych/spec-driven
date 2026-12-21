import { realpathSync } from "node:fs";
import { parseDoctorFiles } from "../../doctor/file-selectors";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { sameSession, sameSource } from "../identity";
import { LOCAL_CODEX as SOURCE, type SessionRef } from "../sessions";
import type { CodexEntryDeps } from "./entry";
import type { ProbeReport } from "./probe";

export function callerOnly(args: readonly string[]) {
  const [command, action] = args;
  return !command || (command === "launch" && action === "review") || ["context", "session", "settings", "playbooks", "gates", "lessons", "graph", "sync-main", "push",
    "publish-docs", "resolve-docs", "merge-back", "close-check"].includes(command)
    || (command === "phase" && ["note", "tick", "park", "unpark"].includes(action ?? ""))
    || (command === "record" && action === "status")
    || (command === "pr" && ["status", "log", "wait"].includes(action ?? ""))
    || (command === "question" && action === "list");
}

export async function commandSessions(args: readonly string[], cwd: string, own: SessionRef, deps: CodexEntryDeps, project: string, planningSpec?: string) {
  const single = callerOnly(args) || (!!planningSpec && args[0] === "doctor" && parseDoctorFiles(args.slice(1))?.spec === planningSpec);
  const verified = await verifyCodexSession(cwd, own, deps, project, single ? "caller" : "all");
  if (!verified.ok) return verified;
  return { ok: true as const, value: {
    endpoint: verified.value.endpoint, sessions: verified.value.snapshot.sessions, sessionScope: single ? "caller" as const : undefined,
  } };
}

export async function verifyCodexCaller(cwd: string, own: SessionRef, deps: CodexEntryDeps, project?: string) {
  const observed = await verifyCodexSession(cwd, own, deps, project, "caller");
  if (!observed.ok) return observed;
  const { snapshot, endpoint } = observed.value;
  const caller = snapshot.sessions.find(s => sameSession(s.ref, own))!;
  return { ok: true as const, value: { caller, endpoint } };
}

export async function verifyCodexSession(cwd: string, own: SessionRef, deps: CodexEntryDeps, project?: string, scope: "caller" | "all" = "all"): Promise<Result<ProbeReport>> {
  const single = scope === "caller";
  const native = await deps.observe({ source: SOURCE, mode: "local-daemon", threadId: own.id, cwd, ...(project && { desktopProject: project }),
    ...(single && { callerOnly: true as const }) });
  if (native.discovery.state !== "observed") return { ok: false, reason: native.discovery.reason };
  if (native.discovery.capability !== "session-discovery" || !sameSource(native.discovery.source, SOURCE)) {
    return { ok: false, reason: "configured native discovery source required" };
  }
  const callers = native.snapshot.sessions.filter(session => sameSession(session.ref, own));
  const coverage = native.snapshot.coverage[0];
  if (native.desktopProject && (!project || (native.desktopProject !== cwd &&
    (native.desktopProject !== project || !relatedCheckout(project, cwd, deps))))) {
    return { ok: false, reason: "Desktop execution requires the original project and a related exclusive clone" };
  }
  const complete = native.snapshot.coverage.length === 1 && coverage?.state === "complete" && sameSource(coverage.source, SOURCE);
  const scoped = single && native.snapshot.sessions.length === 1 && !native.snapshot.coverage.length;
  if (callers.length !== 1 || callers[0]?.cwd !== (native.desktopProject ?? cwd) || (!complete && !scoped)) {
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
