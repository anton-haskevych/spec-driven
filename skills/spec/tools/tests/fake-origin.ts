import { claimKey, type ReadClaim } from "../claims/claim-store";
import { encodeRemotePayload } from "../claims/remote-payload";
import type { Result } from "../core/result";
import type { PrObservation, PrReading } from "../pr/observe";
import type { DocumentChange, RecordHistory } from "../record/confirmed";
import { blobVersion } from "../record/document";
import type { RecordCommit } from "../record/event-rules";
import type { RemoteState } from "../sync/fetch";
import { pullAnswer } from "../pr/pull-answers";
import type { Known } from "../sync/fetch";
import type { UpkeepPorts } from "../sync/keep-current";
import { DAILY } from "../sync/stuck-specs-rules";

interface Commit extends RecordCommit {
  id: string;
  parent: string | undefined;
  files: ReadonlyMap<string, string>;
}

const UNREACHABLE = "origin unreachable";

// One origin that several clones and machines share. It keeps real rules only: a chain of commits, one claim per phase,
// and a clone knows nothing it didn't fetch or push.
export function fakeOrigin() {
  const commits = new Map<string, Commit>();
  const claims = new Map<string, ReadClaim>();
  const pulls = new Map<number, PrReading>();
  let made = 0;
  let tip: string | undefined;
  const id = (what: string) => `${what}${++made}`;
  const filesAt = (at: string | undefined) => (at === undefined ? new Map<string, string>() : commits.get(at)!.files);
  const chain = (from: string | undefined): string[] => {
    const ids: string[] = [];
    for (let at = from; at !== undefined; at = commits.get(at)!.parent) ids.push(at);
    return ids;
  };

  const origin = {
    offline: false,
    githubDown: false,
    // CI by PR number, and the PRs that are in neither of GitHub's lists.
    ci: new Map<number, "SUCCESS" | "FAILURE">(),
    unlisted: new Set<number>(),
    // The tips of cloud workers' branches.
    cloud: new Map<string, string>(),
    watched: new Set<string>(),
    claims,
    pulls,
    tip: () => tip,
    // Every commit on the record, oldest first.
    log: () => chain(tip).reverse().map((at) => commits.get(at)!),
    write(person: string, subject: string, docs: Record<string, string | undefined>): string {
      const files = new Map(filesAt(tip));
      for (const [path, text] of Object.entries(docs)) text === undefined ? files.delete(path) : files.set(path, text);
      const next = id("record");
      commits.set(next, { id: next, parent: tip, person, subject: `record: ${subject}`, paths: Object.keys(docs), files });
      return tip = next;
    },
    replaceRecord(docs: Record<string, string>) {
      tip = undefined;
      return origin.write("someone", "new board", docs);
    },
    // Undefined when somebody has it.
    take(person: string, spec: string, phase: string, sessionId = person): ReadClaim | undefined {
      const key = claimKey({ spec, phase });
      if (claims.has(key)) return undefined;
      const payload = { claim: { spec, phase, sessionId, workspace: `/${person}`, claimedAt: "2026-12-23T10:00:00Z" }, holder: { user: person, host: `${person}-mac` } };
      const claim: ReadClaim = { ...payload, sha: id("claim"), body: encodeRemotePayload(payload.claim, payload.holder) };
      claims.set(key, claim);
      return claim;
    },
    free(spec: string, phase: string): string | undefined {
      const key = claimKey({ spec, phase });
      const { sha } = claims.get(key) ?? {};
      claims.delete(key);
      return sha;
    },
    clone: () => cloneOf(new Set()),
  };

  function cloneOf(here: Set<string>) {
    const history: RecordHistory = {
      contains: (at, commit) => here.has(at) && here.has(commit) && chain(at).includes(commit),
      commits: (from, at) => ({ ok: true, value: (from === undefined ? chain(at) : chain(at).slice(0, chain(at).indexOf(from))).reverse().map((each) => commits.get(each)!) }),
      documents(from, at) {
        const files = filesAt(at);
        const paths = from === undefined ? [...files.keys()] : [...new Set([...filesAt(from).keys(), ...files.keys()])].filter((path) => filesAt(from).get(path) !== files.get(path));
        return { ok: true, value: paths.map((path): DocumentChange => {
          const text = files.get(path);
          return text === undefined ? { path } : { path, text, version: blobVersion(text) };
        }) };
      },
      versions: () => { throw Error("nobody sends a note through this origin"); },
    };
    const knows = (at: string | undefined) => chain(at).forEach((each) => here.add(each));
    return {
      history,
      // What a push leaves behind in the clone that made it.
      knows,
      state({ claims: known }: Known): Result<RemoteState> {
        if (origin.offline) return { ok: false, reason: UNREACHABLE };
        knows(tip);
        return { ok: true, value: { ...(tip && { record: tip }), branches: [], left: new Map(), cloud: [...origin.watched].map(branch => ({ branch, tip: origin.cloud.get(branch) })),
          claims: { ok: true, value: { shas: new Map([...claims].map(([key, { sha }]) => [key, sha])), read: [...claims.values()].filter(({ sha }) => !known.has(sha)) } } } };
      },
    };
  }
  return origin;
}

export type FakeOrigin = ReturnType<typeof fakeOrigin>;

// What a session needs to keep its project current, on this origin and this clock.
export function originPorts(origin: FakeOrigin, now: () => number): UpkeepPorts & { calls: { remote: number; lists: number; pulls: number } } {
  const clone = origin.clone();
  const calls = { remote: 0, lists: 0, pulls: 0 };
  return {
    calls, now, history: clone.history, follow: async () => {}, pause: async () => {}, settle: async () => ({ end: "finished" as const, again: DAILY }), settleSoon: () => {}, bringSoon: () => {}, sendWhatIsLeft: () => {},
    async remote(known) {
      calls.remote++;
      return clone.state(known);
    },
    pulls: {
      async lists() {
        calls.lists++;
        if (origin.offline || origin.githubDown) return { ok: false, reason: UNREACHABLE };
        const listed = [...origin.pulls.values()].filter(({ number }) => !origin.unlisted.has(number));
        const open = listed.filter(({ state }) => state === "OPEN");
        return { ok: true, value: {
          open: open.map((pr) => ({ ...ghJson(pr), statusCheckRollup: origin.ci.has(pr.number) ? [{ name: "tests", status: "COMPLETED", conclusion: origin.ci.get(pr.number) }] : [] })),
          recent: listed.map((pr) => ({ ...ghJson(pr), labels: undefined, latestReviews: undefined, reviewDecision: undefined })),
        } };
      },
      async observe(numbers) {
        calls.pulls++;
        return new Map(numbers.map((number): [number, PrObservation] => {
          const pr = origin.pulls.get(number);
          if (!pr) return [number, { kind: "missing" }];
          return [number, { kind: "read", pr, answer: pullAnswer(ghJson(pr))! }];
        }));
      },
    },
  };
}

// The same PR as `gh` prints it.
function ghJson({ number, branch, state, draft, headRefOid, labels = [], review, reviewIds = [] }: PrReading): Record<string, unknown> {
  return { number, headRefName: branch, headRefOid, state, isDraft: draft, url: "", labels: labels.map((name) => ({ name })),
    ...(review && { reviewDecision: review.toUpperCase().replace("-", "_") }),
    latestReviews: reviewIds.map((id) => ({ id: id.split(":")[0], state: id.split(":")[1] })) };
}

export function pullReading(number: number, rest: Partial<PrReading> = {}): PrReading {
  return { number, branch: `feat/pr-${number}`, state: "OPEN", draft: false, url: "", repository: "o/r", headRefOid: "head", ...rest };
}
