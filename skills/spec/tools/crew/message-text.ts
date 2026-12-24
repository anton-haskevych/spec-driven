import { nameOf, type Worker } from "./rules/crews";

// What a worker reads when its overseer writes to it.

export interface Plugin { root: string; revision: string }

type Sitter = Pick<Worker, "host" | "spec" | "target"> & { hold: boolean };

export function babysitterPrefix({ spec, target, hold }: Omit<Sitter, "host">, { root, revision }: Plugin) {
  const request = ["babysit", spec, target, ...(hold ? ["hold"] : [])].join(" ");
  return 'bun "' + root + '/skills/spec/tools/codex.ts" spec "' + request + '" ' + revision + " --";
}

// A sitter that was woken goes on with the plugin that wakes it.
export function sitterGoesOn(sitter: Sitter, plugin: Plugin) {
  return [
    "Resume your existing PR assignment and claim in the same checkout. Preserve all local work and the original CI timeline.",
    ...commandsFor(sitter, plugin),
    ...(sitter.hold ? ["Hold for review remains mandatory. Never merge this PR."] : []),
  ].join("\n");
}

function commandsFor(sitter: Sitter, plugin: Plugin): string[] {
  switch (sitter.host) {
    // A woken Claude session keeps its own skill and commands.
    case "claude": return [];
    case "codex": return [
      "Use the overseer's installed plugin for this continuation. Keep your original assignment and shipping mode.",
      "Read " + plugin.root + "/skills/spec/native-entry.md and babysit.md. Use this command prefix for each operation.",
      babysitterPrefix(sitter, plugin),
    ];
  }
}

// For one that stopped before it took its claim.
export const STARTUP = "Continue startup in your assigned checkout using the original skill, request and revision. Preserve the existing merge. Refresh context, resolve the failed checks and take the normal phase claim before implementation. Stop on competing ownership.";

export const FROM_OVERSEER = "Your crew overseer sent this message within the existing assignment and approvals.\n";

// A worker in the cloud confirms the number in a commit, and a gap tells it that one got lost.
export const numbered = (number: number, text: string) => `Message ${number}\n\n${text}`;

// To a worker in Claude's cloud. It can only push, so that is how it answers. The commit makes every such message another
// one, or the second would count as heard with the first.
export const cameBackText = (text: string, tip: string) => `${FROM_OVERSEER}What you pushed came back, at ${tip.slice(0, 7)}:\n${text}\nSettle it, run your checks and push. When everything is done, end with a new commit that says Spec-State: done.`;

// To a person, about the same thing again.
export const askAgain = (worker: Worker, text: string) => `The cloud worker on ${nameOf(worker)} was told once, and it came back for the same reason. What should happen?\n${text}`;
