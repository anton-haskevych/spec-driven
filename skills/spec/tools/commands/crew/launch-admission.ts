import { changeIfUnchanged } from "../../claims/atomic-file";
import { activeGrant, storedGrant, writeGrant } from "../../crew/run-authority";
import { parseRunFile } from "../../crew/run-state";
import { normalizePhaseHint } from "../../context/request";
import { admitBackground } from "../../crew/background-admission";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import type { EditInProgress } from "../../workspaces/edit-marker";
import type { CrewLaunchRequest } from "./launch-request";
import { launchControl, serializeLaunch } from "./launch-control";

export type Attempt = Extract<Awaited<ReturnType<typeof admitBackground>>, { ok: true }>["value"];

export function cancellation(attempt: Attempt, store: RunFileStore, control: ReturnType<typeof launchControl>) {
  return async (issue: string | EditInProgress, nothingSent = false) => {
    const first = typeof issue === "string" ? issue : issue.reason;
    const freed = await serializeLaunch(store, () => attempt.cancel(nothingSent));
    if (!freed.ok) return { uncertain: true as const, text: first + " · its slot is still reserved: " + freed.reason + ". The next tick checks it again." };
    // Only an automatic start leaves its key on the run. Any other launch has nothing here to wait for.
    if (storedGrant(store.read() ?? "")?.attempt === attempt.launchKey) await control(async current => {
      const grant = storedGrant(current);
      if (grant?.attempt !== attempt.launchKey) return;
      const { attempt: _, ...prior } = grant;
      changeIfUnchanged(store.path, current, writeGrant(current, { ...prior, stage: "ready" }));
    });
    return typeof issue === "string" ? { text: issue } : { text: issue.reason + " · run crew tick to reassess", edit: issue };
  };
}

export function reserveSelection(request: CrewLaunchRequest, store: RunFileStore, deps: CrewDeps, control: ReturnType<typeof launchControl>) {
  return control(async current => {
    const run = parseRunFile(current);
    const grant = storedGrant(current);
    if (deps.pass && (!grant || grant.id !== deps.pass.grant.id || request.subCommand !== "execute" || !request.picked
      || (run.spec && run.spec !== request.spec) || (grant.version === 1 && grant.stage !== "ready"))) return;
    if (grant?.stage === "attempt" && !run.launched.length && request.subCommand === "execute") return;
    const saved = await admitBackground(store, deps, current, {
      kind: request.subCommand, spec: request.spec,
      id: request.subCommand === "execute" ? normalizePhaseHint(request.target) : request.target,
    });
    if (saved.ok && grant?.stage === "ready" && activeGrant(current, grant.binding)) {
      const next = writeGrant(current, { ...grant, stage: "attempt", attempt: saved.value.launchKey });
      if (!changeIfUnchanged(store.path, current, next)) {
        await saved.value.cancel();
        return;
      }
    }
    return saved;
  });
}
