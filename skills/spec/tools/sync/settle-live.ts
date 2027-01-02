import { olderMerges, recordOlderMerges } from "./older-merges";
import { isoDay } from "../core/schedule";
import { mergeTimes } from "../pr/seen-pulls";
import type { PhaseMerge } from "../plan/docs/delivery-doc";
import { releaseCandidates } from "../plan/live-candidates";
import type { Publication, ReleaseProof } from "../plan/ops/live";
import type { DeploySetting, ParsedSettings } from "../playbook/settings";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import type { SpecEvidence } from "../plan/spec-evidence";
import { publishLive, type JudgedMain } from "./publish-live";
import { observeReleases, releaseChecks, type Check, type Observer } from "./release-observe";
import { failed, type SettleEnding } from "./settle-ending";

interface LivePorts extends Omit<Observer, "contains"> {
  source: boolean;
  evidence: SpecEvidence;
  record: RecordPort;
  view: RecordView;
  policy: ParsedSettings;
  // For a spec, which hears about it when nobody knows.
  paths(sha: string, spec: string): readonly string[] | undefined;
  contains(merge: string, descendant: string, spec: string): boolean;
  main?: JudgedMain;
  current(): Publication | undefined;
}

type Route = { kind: "automatic" } | { kind: "gate"; gate: string } | { kind: "manual" } | { kind: "held"; reason: string };

function releaseRoute(deploy: DeploySetting | undefined, paths: readonly string[] | undefined): Route {
  if (!paths?.length) return { kind: "held", reason: "changed paths unavailable" };
  if (deploy?.paths.some(pattern => paths.some(path => new Bun.Glob(pattern).match(path))))
    return deploy.gate ? { kind: "gate", gate: deploy.gate } : { kind: "manual" };
  return { kind: "automatic" };
}

type SpecMerge = PhaseMerge & { spec: string };

function releasePolicy(merges: SpecMerge[], { paths, policy }: LivePorts) {
  const { deploy } = policy.settings;
  const changes = new Map<string, readonly string[] | undefined>();
  for (const { mergedSha, spec } of merges) if (!changes.has(mergedSha)) changes.set(mergedSha, paths(mergedSha, spec));
  const route = (sha: string, files: string[] | null): Route => {
    if (!changes.has(sha)) return { kind: "held", reason: "waiting for merge proof" };
    const local = changes.get(sha);
    if (deploy && !files) return { kind: "held", reason: "PR files unavailable" };
    return releaseRoute(deploy, local?.length ? [...local, ...(files ?? [])] : undefined);
  };
  return {
    paths: !!deploy,
    route,
    hold(sha: string, files: string[] | null) {
      const result = route(sha, files);
      if (result.kind === "gate") return `awaiting gate ${result.gate}`;
      if (result.kind === "manual") return "awaiting manual release";
      if (result.kind === "held") return result.reason;
    },
  };
}

const FRESH_MS = 60 * 60_000;

export async function settleLive(ports: LivePorts): Promise<SettleEnding> {
  const { record, view, policy, current, at } = ports;
  if (ports.source) return { end: "not here", why: "source checkout" };
  if (policy.problems.length || !policy.settings.board.record || policy.settings.docs !== "main") return { end: "not here", why: "published board settings unavailable" };
  const merges = releaseCandidates(view).flatMap(({ spec, merges }) => merges.map(merge => ({ ...merge, spec })));
  const routing = releasePolicy(merges, ports);
  const older = olderMerges(view);
  const specOf = new Map([...older, ...merges].map(({ mergedSha, spec }) => [mergedSha, spec]));
  const checks = await observeReleases({ ...ports, contains: (sha, next) => ports.contains(sha, next, specOf.get(sha)!) }, [...older, ...merges], routing);
  const nextRead = isUndecided(ports, { older, merges }, checks, routing.route);
  if (!checks) return { ...failed("another observer or an unavailable release history"), nextRead };
  const seen = older.flatMap(({ spec, number, head, mergedSha }) => {
    const check = checks.get(mergedSha);
    return check?.merged && check.number === number && check.head === head ? [{ spec, number, head, mergedSha }] : [];
  });
  const unproven = await recordOlderMerges(record, view, ports.evidence, seen);
  if (unproven.why) return { ...failed(unproven.why), nextRead };
  const proofs = new Map<string, ReleaseProof>();
  let waiting: string | undefined;
  for (const { mergedSha: sha, number, head, passedGate } of merges) {
    const check = checks.get(sha), route = routing.route(sha, check?.files ?? null);
    if (!check?.merged || number !== check.number || head !== check.head) {
      waiting ??= check?.reason || "waiting for verified release evidence";
      continue;
    }
    if (route.kind === "gate" && passedGate === route.gate) proofs.set(sha, { number, head, policy: "gate", gate: route.gate });
    else if (route.kind === "automatic" && check.settled) proofs.set(sha, { number, head, policy: "automatic" });
    else waiting ??= routing.hold(sha, check.files) ?? check.reason;
  }
  const unpublished = await publishLive(record, view, proofs, isoDay(new Date(at)), current, undefined, ports.main);
  if (unpublished.why) return { ...failed(unpublished.why), nextRead };
  const unsure = Object.fromEntries([...unproven.specs, ...unpublished.specs]);
  if (Object.keys(unsure).length) return { ...failed(Object.values(unsure)[0]!), unsure, nextRead };
  return waiting ? { end: "waits", why: waiting, nextRead } : { end: "finished", nextRead };
}

// Whether GitHub can decide about one of these at any moment: it merged in the last hour, or nobody looked at it yet, because
// one settle looks at ten. A person's release comes as a change of the board.
function isUndecided({ hub, project, at }: LivePorts, { older, merges }: Record<"older" | "merges", PhaseMerge[]>, seen: ReadonlyMap<string, Check> | undefined, route: (sha: string, files: string[] | null) => Route): boolean {
  const stored = seen ? undefined : releaseChecks(hub, project), checks = seen ?? (stored?.ok ? stored.value : new Map<string, Check>());
  const times = mergeTimes(hub, project);
  const isOpen = ({ mergedSha, number }: PhaseMerge, isDecided: (check: Check) => boolean) => {
    const check = checks.get(mergedSha), mergedAt = check?.merged ?? times.get(number);
    return !check || (!isDecided(check) && mergedAt !== undefined && at - Date.parse(mergedAt) < FRESH_MS);
  };
  return older.some((merge) => isOpen(merge, ({ merged }) => merged !== null))
    || merges.some((merge) => isOpen(merge, ({ settled, files }) => settled || ["gate", "manual"].includes(route(merge.mergedSha, files).kind)));
}
