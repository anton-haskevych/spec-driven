import { isoDay } from "../core/schedule";
import type { PhaseMerge } from "../plan/docs/delivery-doc";
import { releaseCandidates } from "../plan/live-candidates";
import type { Publication, ReleaseProof } from "../plan/ops/live";
import type { DeploySetting, ParsedSettings } from "../playbook/settings";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { publishLive, type JudgedMain } from "./publish-live";
import { observeReleases, type Observer } from "./release-observe";
import { DAILY, failed, type SettleEnding } from "./settle-ending";

interface LivePorts extends Omit<Observer, "contains"> {
  // When this settle began.
  at: number;
  source: boolean;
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

export async function settleLive(ports: LivePorts): Promise<SettleEnding> {
  const { record, view, policy, current, at } = ports;
  if (ports.source) return { end: "not here", why: "source checkout", again: DAILY };
  if (policy.problems.length || !policy.settings.board.record || policy.settings.docs !== "main") return { end: "not here", why: "published board settings unavailable", again: DAILY };
  const merges = releaseCandidates(view).flatMap(({ spec, merges }) => merges.map(merge => ({ ...merge, spec })));
  const routing = releasePolicy(merges, ports);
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
  if (unpublished.why) return failed(unpublished.why, again);
  const unsure = Object.fromEntries(unpublished.specs);
  if (Object.keys(unsure).length) return { ...failed(Object.values(unsure)[0]!, again), unsure };
  return waiting ? { end: "waits", why: waiting, again } : { end: "finished", again };
}
