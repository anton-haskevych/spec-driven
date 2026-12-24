import type { Worker } from "./rules/crews";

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
