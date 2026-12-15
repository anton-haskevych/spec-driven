import { realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../../../../claims/managed-store";
import { gitAt } from "../../../../core/git";
import { systemRunner } from "../../../../core/run";
import { SPEC_NAME } from "../../../../launch/title";
import { sameSession } from "../../../../runtime/identity";
import { captureRestartCodex } from "../../../../runtime/codex/active-capture";
import { inspectCandidate } from "../../../../runtime/codex/candidate";
import { controlCrew, type CrewEntryPorts, type CrewRequest } from "./crew-entry-control";
import type { RestartCatalogs } from "../../../../runtime/codex/installed-restart";
import { managedReaders } from "../../../../runtime/codex/managed";

export type { CrewEntryPorts, CrewRequest } from "./crew-entry-control";

const unknown = { ok: false, reason: "Verify the active Codex overseer and the original one-spec crew request." } as const;

export async function runCrewEntry(input: CrewRequest, ports: CrewEntryPorts, catalogs?: RestartCatalogs) {
  try {
    const request = structuredClone(input);
    const { spec, action } = request;
    if (!spec || !SPEC_NAME.test(spec) || (action !== "resume" && action !== "confirm-resume")) return unknown;
    const cwd = realpathSync(process.cwd());
    const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../../../../..")));
    const native = await managedReaders(cwd, "codex");
    if (!assets.ok || !native.ok) return unknown;
    const { own, holder, common } = native.value;
    const origin = () => claimOriginKey(gitAt(cwd, systemRunner));
    const initial = origin();
    const remote = gitAt(cwd, systemRunner).out(["remote", "get-url", "origin"]);
    if (!initial.ok || !initial.value || !remote.ok) return unknown;
    const { root, revision } = assets.value;
    const capture = await captureRestartCodex({ cwd, expectedOwn: own, revision },
      action === "resume" ? "question" : "reply", catalogs?.codex);
    if (!capture.ok) return unknown;
    const { executionPath, matchesRequest, refresh, binding, selectionId, originalTurn, matchesQuestion, matchesAnswer } = capture.value;
    const skill = join(root, "skills/spec/SKILL.md");
    return await controlCrew(request, ports, {
      cwd, common, origin: initial.value, originUrl: remote.value, binding, selectionId, originalTurn, matchesQuestion, matchesAnswer,
      delivery: ports.delivery,
      executionPath, matchesRequest, owner: { session: own, machine: holder.host, user: holder.user },
      installation: { ...assets.value, source: own.source, skill },
      async current() {
        if (realpathSync(process.cwd()) !== cwd || !(await refresh()).ok) return false;
        const latest = await native.value.refreshSessions();
        const key = origin();
        if (!key.ok || key.value !== initial.value || !latest.ok || latest.value.coverage.some(row => row.state !== "complete")) return false;
        const rows = latest.value.sessions.filter(row => sameSession(row.ref, own));
        const caller = rows[0];
        return rows.length === 1 && caller?.cwd === cwd && caller.status === "busy"
          && !caller.parent && !caller.continuation && !caller.attention;
      },
    }, systemRunner);
  } catch { return unknown; }
}
