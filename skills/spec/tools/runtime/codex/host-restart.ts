import { realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../../claims/managed-store";
import { gitAt } from "../../core/git";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../sessions";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSource } from "../identity";
import { captureRestartCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import { type InstalledSelection } from "./installed-selection";
import { initialWriterProject } from "./writer-project";
import { managedReaders } from "./managed";

const stale = { ok: false, reason: "Restart evidence changed or is unavailable. Check this checkout and both installed writers again." } as const;

export async function readRestartHost(stage: "question" | "reply") {
  const cwd = realpathSync(process.cwd());
  const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../../..")));
  if (!assets.ok) return stale;
  const { root, revision } = assets.value;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok || !(await initialWriterProject(cwd, native.value)).ok) return stale;
  const { own, holder, common } = native.value;
  const origin = () => claimOriginKey(gitAt(cwd, systemRunner));
  const initial = origin();
  if (!initial.ok || !initial.value) return stale;
  const captured = await captureRestartCodex({ cwd, expectedOwn: own, revision }, stage);
  if (!captured.ok) return stale;
  const { executionPath, refresh } = captured.value;
  if (!["spec", "spec-execute"].some(name => executionPath === join(root, "skills", name, "SKILL.md"))) return stale;

  const unchanged = () => {
    const current = origin();
    return current.ok && current.value === initial.value && realpathSync(process.cwd()) === cwd;
  };
  const input: InstalledSelection = {
    cwd, executionPath, revision, expectedOwn: own,
    async read(dir, source, signal) {
      if (signal.aborted || dir !== cwd || !unchanged()) return stale;
      const snapshot = { source, cwd, state: "complete" } as const;
      // writerParticipation rejects unrepresented occupants using the independent native snapshot.
      if (sameSource(source, CLAUDE_CODE_SOURCE)) return { ok: true, value: { ...snapshot, sessions: [] } };
      if (!sameSource(source, LOCAL_CODEX)) return stale;
      const row = await refresh(signal);
      return row.ok && unchanged() ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : stale;
    },
  };
  return { ok: true, input, holder, common, originKey: initial.value, capture: captured.value, unchanged } as const;
}
