import type { MergeEvidence } from "../plan/delivery-history";
import { olderMerges, recordOlderMerges } from "./older-merges";
import { isoDay } from "../core/schedule";
import type { PhaseMerge } from "../plan/docs/delivery-doc";
import { releaseCandidates } from "../plan/live-candidates";
import type { Publication, ReleaseProof } from "../plan/ops/live";
import type { DeploySetting, ParsedSettings } from "../playbook/settings";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { publishLive } from "./publish-live";
import { observeReleases, type Observer } from "./release-observe";

interface LivePorts extends Observer {
  source: boolean;
  evidence: MergeEvidence;
  record: RecordPort;
  view: RecordView;
  policy: ParsedSettings;
  paths(sha: string): string[] | undefined;
  published?(): boolean;
  current(): Publication | undefined;
}

type Route = { kind: "automatic" } | { kind: "gate"; gate: string } | { kind: "held"; reason: string };

function releaseRoute(deploy: DeploySetting | undefined, paths: string[] | undefined): Route {
  if (!paths?.length) return { kind: "held", reason: "changed paths unavailable" };
  if (deploy?.paths.some(pattern => paths.some(path => new Bun.Glob(pattern).match(path))))
    return deploy.gate ? { kind: "gate", gate: deploy.gate } : { kind: "held", reason: "awaiting manual release" };
  return { kind: "automatic" };
}

function releasePolicy(merges: PhaseMerge[], { paths, policy }: LivePorts) {
  const { deploy } = policy.settings;
  const changes = new Map<string, string[] | undefined>();
  for (const { mergedSha } of merges) if (!changes.has(mergedSha)) changes.set(mergedSha, paths(mergedSha));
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
      if (result.kind === "held") return result.reason;
    },
  };
}

export async function settleLive(ports: LivePorts): Promise<string | undefined> {
  const { record, view, policy, current, at } = ports;
  if (ports.source) return "source checkout";
  if (policy.problems.length || !policy.settings.board.record || policy.settings.docs !== "main") return "published board settings unavailable";
  const merges = releaseCandidates(view).flatMap(row => row.merges);
  const routing = releasePolicy(merges, ports);
  const older = olderMerges(view);
  const checks = await observeReleases(ports, [...older, ...merges], routing);
  if (!checks) return "another observer or an unavailable release history";
  const seen = older.flatMap(({ spec, number, head, mergedSha }) => {
    const check = checks.get(mergedSha);
    return check?.merged && check.number === number && check.head === head ? [{ spec, number, head, mergedSha, endedAt: check.merged }] : [];
  });
  if (seen.length) {
    const problem = await recordOlderMerges(record, ports.evidence, seen);
    if (problem) return problem;
  }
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
  return await publishLive(record, view, proofs, isoDay(new Date(at)), current, undefined, ports.published) ?? waiting;
}
