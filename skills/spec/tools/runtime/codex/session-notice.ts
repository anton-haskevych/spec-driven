import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { SPEC_NAME } from "../../launch/title";
import { specPlanProblems } from "../../plan/docs/spec-plan";
import { readWritablePlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { readRecordSnapshot, recordLayout } from "../../record/view";
import type { CodexInstallationReader } from "./installation";
import { qualifiedNotice } from "./managed-entry";
import { published } from "./page-request";
import { nativeRecordReader } from "./record-status";

const blocked = { ok: false, reason: "Verify this session and refresh the published board before checking for plan changes." } as const;

export async function runSessionNotice(argv: readonly string[], catalog?: CodexInstallationReader) {
  try {
    const [command, action, spec] = argv;
    if (argv.length !== 3 || command !== "session" || action !== "notice" || !spec || !SPEC_NAME.test(spec)) return blocked;
    const reader = await nativeRecordReader(argv.join(" "), catalog);
    if (!reader || reader.report.pending !== 0 || !loadSettings(reader.cwd).board.record) return blocked;
    const { git, own, cwd, report: { tip } } = reader;
    const origin = claimOriginKey(git);
    const port = gitRecordPort(git);
    if (!port || !tip || !origin.ok || !origin.value || published(reader) !== tip) return blocked;
    const read = readRecordSnapshot(port, tip);
    if (!read.ok || recordLayout(read.value) !== RECORD_LAYOUT) return blocked;
    const plan = readWritablePlan(read.value, spec);
    if (!plan || plan.spec.layout !== RECORD_LAYOUT || specPlanProblems(plan.spec, plan.phases).length
      || !await reader.current() || published(reader) !== tip || !isDeepStrictEqual(origin, claimOriginKey(git))) return blocked;
    const notice = qualifiedNotice({ own, cwd, originKey: origin.value }, plan);
    return { ok: true, value: { kind: "notice", spec, version: plan.spec.planVersion, tip, notice } } as const;
  } catch { return blocked; }
}

if (import.meta.main) {
  const result = await runSessionNotice(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
