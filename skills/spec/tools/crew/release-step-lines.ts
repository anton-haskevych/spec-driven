import type { ReleaseRequest } from "../plan/docs/release-doc";
import type { ReleaseSituation, ReleaseStep } from "./rules/release-step";

export interface ReleaseLines {
  // What happened or is under way.
  done: string[];
  // What the overseer has to do.
  forYou: string[];
}

// Where a release stands and who acts next.
export function releaseStepLines(spec: string, step: ReleaseStep, { release, contents }: ReleaseSituation): ReleaseLines {
  const say = (line: string) => `Release of ${spec} · ${line}`;
  const carried = phasesOf(release);
  switch (step.kind) {
    case "wait":
      return { done: [say(`${release.pr ? `PR #${release.pr} covers ${carried}. ` : readyLine(contents)}Waiting for ${step.for}. Nothing else starts on ${spec} meanwhile.`)], forYou: [] };
    case "ask":
      return { done: [], forYou: [say(`waits for you: ${step.about}. ${wayOut(spec, step, release)}`)] };
    case "launch":
      return { done: [], forYou: [say(`${release.pr ? `PR #${release.pr}` : `one PR for ${carried}`}: ${step.because} → ${launchLine(spec, step)}`)] };
    case "closed":
      return { done: [], forYou: [say(`PR #${step.number} was closed without merging. Nothing is lost, and none of ${carried} counts as shipped. Work is stopped until someone says "reopen it" (reopen #${step.number} on GitHub) or "carry on without it" (crew release --spec ${spec} --stop)`)] };
    case "continue":
    case "end":
    case "finish":
    case "save-number":
    case "seal":
    case "unseal":
      return { done: [], forYou: [] };
  }
}

function launchLine(spec: string, step: Extract<ReleaseStep, { kind: "launch" }>): string {
  if (step.approved) return `crew launch babysit ${spec} default --note "<reviewer> approved it: merge on green"`;
  const review = step.review === undefined ? "" : ` --review ${step.review} --note "<each comment>"`;
  return `crew launch babysit ${spec} default [hold]${review}`;
}

function wayOut(spec: string, { about, uncounted }: Extract<ReleaseStep, { kind: "ask" }>, { sealed, pr }: ReleaseRequest): string {
  if (uncounted) return `Read what it merged. To go on without counting that work as shipped: crew continue --spec ${spec}. It stays in its lanes and goes into the next release`;
  const release = `crew release --spec ${spec}`;
  const merge = /^merge ([0-9a-f]+) threw away/.exec(about)?.[1];
  if (merge) return `Compare it with both parents. Nothing is lost, as after a rename: ${release} --attribute ${merge} --by <the phase that merged | pr>. Otherwise have a worker bring it back`;
  if (/^commit |nobody recorded/.test(about)) return `Look at the commits, then say whose they are: ${release} --attribute <commit | from..to> --by <phase | pr>`;
  return sealed && pr ? "Settle it, or close the PR" : `Settle it and the release goes on by itself, or drop the request: ${release} --stop`;
}

function readyLine(contents: ReleaseSituation["contents"]): string {
  return contents?.kind === "blocked" && contents.ready.length > 0 ? `${namePhases(contents.ready)} ready. ` : "";
}

function phasesOf({ sealed }: ReleaseRequest): string {
  return namePhases(sealed?.phases.map(({ id }) => id) ?? []);
}

export function namePhases(ids: readonly string[]): string {
  return `phase${ids.length === 1 ? "" : "s"} ${ids.join(", ")}`;
}
