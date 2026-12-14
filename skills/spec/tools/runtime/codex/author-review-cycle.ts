import { join } from "node:path";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSource } from "../identity";
import { requestAuthorReview, resumeAuthorReview } from "./author-review";
import type { ResumeReview } from "./author-review-assignments";
import { inspectCandidate } from "./candidate";
import { resumeIdeaRequest, runIdeaRequest } from "./idea-request";
import type { CodexInstallationReader } from "./installation";
import { runPlanningEntry, type PlanningEntry } from "./planning-entry";

type Host = NonNullable<Parameters<typeof resumeAuthorReview>[1]>;
type Capture = Pick<PlanningEntry, "cwd" | "revision" | "legacyProjectDir" | "spec"> & {
  keywords: string; paths: string[];
} & ({ action: "idea"; request: string; title: string } | { action: "resume-idea" });
export type PlanningStep = Capture | PlanningEntry;
type AuthorStep = PlanningStep | Parameters<typeof requestAuthorReview>[0];
export type CycleStep = AuthorStep | ({ action: "review" } & ResumeReview);
export type CycleHost = Host & { revision: string; catalog: CodexInstallationReader };

const unavailable = { ok: false, kind: "blocked", reason: "Cannot verify private review host. Preserve local work." } as const;

// The controller owns the isolated installer reader. Never redirect session
// discovery, decisions, assignments or launch to that installer connection.
export function sessionConnection(host: CycleHost): Host["connect"] {
  const { catalog, cwd } = host;
  return async endpoint => {
    const connected = await host.connect(endpoint);
    if (!connected.ok) return connected;
    const rpc = connected.value;
    return { ok: true, value: {
      close: () => rpc.close(),
      async request(method, params) {
        if (method !== "plugin/installed" && method !== "skills/list") return rpc.request(method, params);
        if (!sameSource(catalog.source, LOCAL_CODEX) || !Array.isArray(params.cwds)
          || params.cwds.length !== 1 || params.cwds[0] !== cwd
          || params.forceReload !== (method === "skills/list" ? true : undefined)) return unavailable;
        const signal = AbortSignal.timeout(5_000);
        const read = await catalog.request(method, { cwds: [cwd], ...(method === "skills/list" && { forceReload: true }) }, signal);
        return !signal.aborted && sameSource(catalog.source, LOCAL_CODEX) ? read : unavailable;
      },
    } };
  };
}

function captureIdea(step: Capture, root: string, catalog: CodexInstallationReader) {
  const { cwd, revision, legacyProjectDir, spec, keywords, paths } = step;
  if ("stage" in step) return unavailable;
  if (step.action === "resume-idea")
    return resumeIdeaRequest({ cwd, revision, legacyProjectDir, root }, spec, { catalog, keywords, paths });
  const { request, title } = step;
  return runIdeaRequest({ cwd, revision, legacyProjectDir, root }, [
    "--skill", join(root, "skills/spec/SKILL.md"),
    "--request", request, "--revision", revision, "--legacy-project", legacyProjectDir,
    "--idea-slug", spec, "--", "capture", title,
  ], { catalog, keywords, paths });
}

export async function runAuthorReviewCycle(input: CycleStep, host: CycleHost) {
  try {
    const step = structuredClone(input);
    const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
    if (!assets.ok || host.revision !== assets.value.revision || !sameSource(host.catalog.source, LOCAL_CODEX)) return unavailable;
    const connect = sessionConnection(host);
    if (step.action === "review") {
      const { action, ...resume } = step;
      return await resumeAuthorReview(resume, { ...host, connect });
    }
    if ("cwd" in step && (step.cwd !== host.cwd || step.revision !== host.revision)) return unavailable;
    const result = step.action === "idea" || step.action === "resume-idea" ? await captureIdea(step, assets.value.root, host.catalog)
      : "cwd" in step ? await runPlanningEntry(step, { ...host, assets: assets.value, connectAuthor: connect })
      : await requestAuthorReview(step, { ...host, connect });
    if (!result.ok) return { ...result, kind: "blocked" } as const;
    return { ok: false, kind: "pending", action: step.action, message: result.value } as const;
  } catch { return unavailable; }
}
