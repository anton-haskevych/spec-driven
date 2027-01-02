import { isoDay } from "../core/schedule";
import type { PhaseMerge } from "../plan/docs/delivery-doc";
import { releaseCandidates } from "../plan/live-candidates";
import type { Publication, ReleaseProof } from "../plan/ops/live";
import type { DeploySetting, ParsedSettings } from "../playbook/settings";
import type { Contained } from "../plan/delivery-history";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { publishLive, type JudgedMain } from "./publish-live";
import { observeReleases, type Observer } from "./release-observe";
import { failed, type SettleEnding } from "./settle-ending";
import { DAILY, refusals } from "./stuck-specs-rules";

interface LivePorts extends Omit<Observer, "contains"> {
  // When this settle began.
  at: number;
  source: boolean;
  record: RecordPort;
  view: RecordView;
  policy: ParsedSettings;
  // For a spec, which hears about it when nobody knows. "not asked": another settle does.
  paths(sha: string, spec: string): readonly string[] | "not asked" | undefined;
  contains(merge: string, descendant: string, spec: string): Contained;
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

function releasePolicy({ policy }: LivePorts, changes: ReadonlyMap<string, readonly string[] | undefined>) {
  const { deploy } = policy.settings;
  const route = (sha: string, files: string[] | null): Route => {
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

// Nothing is said about the release of a merge that Git wasn't asked about yet.
function judgeable(all: SpecMerge[], { paths }: LivePorts) {
  const changes = new Map<string, readonly string[] | undefined>(), unasked = new Set<string>();
  for (const { mergedSha, spec } of all) {
    if (changes.has(mergedSha) || unasked.has(mergedSha)) continue;
    const found = paths(mergedSha, spec);
    if (found === "not asked") unasked.add(mergedSha);
    else changes.set(mergedSha, found);
  }
  return { changes, merges: all.filter(({ mergedSha }) => !unasked.has(mergedSha)) };
}

export async function settleLive(ports: LivePorts): Promise<SettleEnding> {
  const { record, view, policy, current, at } = ports;
  if (ports.source) return { end: "not here", why: "source checkout", again: DAILY };
  if (policy.problems.length || !policy.settings.board.record || policy.settings.docs !== "main") return { end: "not here", why: "published board settings unavailable", again: DAILY };
  const { merges, changes } = judgeable(releaseCandidates(view).flatMap(({ spec, merges }) => merges.map(merge => ({ ...merge, spec }))), ports);
  const routing = releasePolicy(ports, changes);
  const specOf = new Map(merges.map(({ mergedSha, spec }) => [mergedSha, spec]));
  const observed = await observeReleases({ ...ports, contains: (sha, next) => ports.contains(sha, next, specOf.get(sha)!) }, merges, routing);
  if (!observed) return failed("another observer or an unavailable release history");
  const { checks, next } = observed, again = next === undefined ? DAILY : Math.min(DAILY, Math.max(0, next - at));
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
  const stuck = refusals(unpublished.refused), left = unpublished.why ?? [...unpublished.later.values()][0];
  if (left !== undefined) return { ...failed(left, again), stuck };
  const [refused] = stuck.values();
  if (refused) return { end: "failed", why: refused.raw, again, stuck };
  return waiting ? { end: "waits", why: waiting, again } : { end: "finished", again };
}
