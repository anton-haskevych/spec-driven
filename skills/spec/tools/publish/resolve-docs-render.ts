import { MAX_ROUNDS, type Resolution } from "./resolve-docs";
import { resolveDocsCommand } from "./render";

const SHORT_SHA = 7;

export function resolutionLines(resolution: Resolution, spec?: string): string[] {
  switch (resolution.kind) {
    case "conflict":
      return [conflictLine(resolution, resolveDocsCommand(spec) + " --push")];
    case "unfinished":
    case "refused":
      return [`resolve-docs: ${resolution.reason}`];
    case "stuck":
      return [`resolve-docs: still conflicting after ${MAX_ROUNDS} rounds in ${resolution.paths.join(", ")} — your resolution stays in ${resolution.tree}; stop and report Blocked:`];
    case "pushed": {
      const landed = `Resolved: docs on main (${resolution.sha.slice(0, SHORT_SHA)})`;
      const { caughtUp } = resolution;
      if (!caughtUp.ok) return [landed, `resolve-docs: this checkout didn't catch up: ${caughtUp.reason}`];
      const checkout = caughtUp.value.checkout;
      return [landed + (checkout ? " · " + checkout + " caught up" : " · checkout unchanged"), ...caughtUp.value.lines];
    }
  }
}

function conflictLine({ tree, paths, round }: Extract<Resolution, { kind: "conflict" }>, resume: string): string {
  const of = `round ${round}/${MAX_ROUNDS}`;
  const commit = `git -C ${tree} commit -a --no-edit`;
  if (paths.length === 0) return `resolve-docs: merged onto origin's tip in ${tree} (${of}) — if it isn't committed yet, ${commit}; then ${resume}`;
  return `resolve-docs: conflicts in ${paths.join(", ")} (${of}) — edit them there, not in this checkout (keep both sides' changes; for a single value take the newer), then ${commit}, then ${resume}`;
}
