import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { releasePublished, type Cleanup, type ReleaseDecision } from "../../commands/handoff-release";
import { keep } from "../../commands/release-check";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { clearQueue } from "./field-request-guard";
import type { PhaseHandoff } from "./handoff-binding";
import { readEntry } from "./managed-entry-intent";
import { releaseSelection } from "./phase-release";
import { markerAt } from "./pre-send-recovery";
import { cleanupOf, releasePath, type Selection } from "./release-decision";

const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function decision(s: Selection, file: string, recovering: boolean): ReleaseDecision | undefined {
  const scope = hash([s.proof, s.publication, s.anchor]);
  const encode = (cleanup: Cleanup) => JSON.stringify({ cleanup, scope });
  let saved = readEntry(file);
  let identity = markerAt(file);
  const row = parseJson(saved ?? "");
  const previous = isRecord(row) ? cleanupOf(row.cleanup) : undefined;
  if (recovering ? !previous || !identity || saved !== encode(previous) : saved !== undefined) return;
  const intact = () => s.intact() && clearQueue(s.common) && readEntry(file) === saved && isDeepStrictEqual(markerAt(file), identity);
  return {
    previous, intact, current: async () => await s.current() && intact(),
    decide: cleanup => !previous && intact() && !!cleanup.child === !!s.proof.board,
    reserve(cleanup) {
      if (previous || !intact()) return false;
      saved = encode(cleanup);
      if (!createExclusive(file, saved, crypto.randomUUID())) return false;
      identity = markerAt(file);
      return !!identity && intact();
    },
  };
}

export async function closeScoped(state: PhaseHandoff) {
  const s = await releaseSelection(state);
  if (!s || !state.scoped || !await s.current()) return keep;
  return closeSelection(s, state.marker, state.recoveringRelease);
}

export async function closeSelection(s: Selection, marker: string, recovering: boolean) {
  const file = releasePath(s.common, s.proof.request);
  const approval = decision(s, file, recovering);
  if (!approval || !await approval.current()) return keep;
  const result = await releasePublished(s.cwd, s.proof, s.deps, approval);
  if (!result.ok || result.value.kind !== "released" || !approval.intact()) return keep;
  const receipt = hash([s.proof, s.publication, readEntry(file), markerAt(file), result.value.board]);
  const path = marker + ".released";
  if (!createExclusive(path, receipt, crypto.randomUUID()) && readEntry(path) !== receipt) return keep;
  return { ok: true, value: { kind: "closed", verdict: result.value.verdict } } as const;
}
