import { nameOf, type Worker } from "./rules/crews";
import type { InstructionChange } from "./rules/instructions";

// What a worker reads when its overseer writes to it.

export interface Plugin { root: string; revision: string }

export const FROM_OVERSEER = "Your crew overseer sent this message within the existing assignment and approvals.\n";

type Sitter = Pick<Worker, "host" | "spec" | "target"> & { hold: boolean };

export function babysitterPrefix({ spec, target, hold }: Omit<Sitter, "host">, { root, revision }: Plugin) {
  const request = ["babysit", spec, target, ...(hold ? ["hold"] : [])].join(" ");
  return 'bun "' + root + '/skills/spec/tools/codex.ts" spec "' + request + '" ' + revision + " --";
}

export function sitterGoesOn(sitter: Sitter, plugin: Plugin) {
  return [
    "Resume your existing PR assignment in the same checkout. Preserve local work and the shipping mode.",
    "Check pr log and claim ownership. Keep the existing claim and CI timeline for an interrupted wait. After an explicit release follow babysit.md §4.",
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

// A worker here reads the words with the command, which also shows that it did. One in the cloud has none, and one that an older
// version started may not know it, so they get everything that counts now.
export function changedInstructions({ kind, spec, target, cloud, knownInstructions }: Worker, { change: { added, ended }, lines }: { change: InstructionChange; lines: readonly string[] }, person: string): string {
  const what = [...added.map((id) => `${id} is new`), ...ended.map((id) => `${id} no longer counts`)].join(", ");
  const fact = `${person} changed what counts for ${kind === "execute" ? "phase" : "PR group"} ${target} of ${spec} (${what}).`;
  if (cloud || !knownInstructions) return `${FROM_OVERSEER}${fact} This counts now, and approves nothing:\n${lines.join("\n") || "No instructions."}`;
  return `${fact} Run \`crew instructions ${spec} ${target}\` with the spec tool you use already, and follow what it prints. It approves nothing.`;
}

// For one that stopped before it took its claim.
export const STARTUP = "Continue startup in your assigned checkout using the original skill, request and revision. Preserve the existing merge. Refresh context, resolve the failed checks and take the normal phase claim before implementation. Stop on competing ownership.";

// A worker in the cloud confirms the number in a commit, and asks about one that is missing. What was lost or turned down
// is said again under another number, or nobody needs it any more.
export function numbered(number: number, text: string, confirmed = number - 1): string {
  const missing = Array.from({ length: Math.max(0, number - 1 - confirmed) }, (_, at) => confirmed + 1 + at);
  const gap = missing.length ? `Message ${missing.join(", ")} may never have reached you. Don't ask for it: nothing in it is open any more.\n\n` : "";
  return `Message ${number}\n\n${gap}${text}`;
}

// To a worker in Claude's cloud. It can only push, so that is how it answers. The commit makes every such message another
// one, or the second would count as heard with the first.
export const cameBackText = (text: string, tip: string) => `${FROM_OVERSEER}What you pushed came back, at ${tip.slice(0, 7)}:\n${text}\nSettle it, run your checks and push. When everything is done, end with a new commit that says Spec-State: done.`;

// The answer to what it asked. Only a person's own words pass a gate, so they are quoted with their name, and no others.
export const answerText = ({ question, words, by }: { question: string; words: string; by?: string }) =>
  `${FROM_OVERSEER}The answer to your question "${question}":\n${by === undefined ? `Your overseer: "${words}"\nThis approves no gate.` : `${by}: "${words}"`}\nGo on with your phase.`;

export const STILL_THERE = `${FROM_OVERSEER}Nothing came from you for 45 minutes. Confirm this message with a commit, push it, say in its body where you stand, and go on. Without a push in the next 30 minutes this launch is closed, and somebody else goes on from your last one.`;

export const BEGIN_NOW = `${FROM_OVERSEER}Nothing came from you since you were started, so something may have failed in the setup of your machine. Begin now with your first message: get your branch and push the first commit, which also confirms this message. If something doesn't work on the machine, say in its body what and what it printed. Without a push in the next 15 minutes this launch is closed, and somebody else builds the phase.`;

export const LEAVE_NOW = `${FROM_OVERSEER}Stop now. Commit everything, also half a task, but name no task that isn't finished. Skip the checks. Say in the body where you stand and what comes next, confirm this message, push and end your turn. You have five minutes. Nobody reads what you push after that.`;

// To a worker on this computer.
export const MOVE_NOW = "The user wants this phase to go on in Claude's cloud. Commit everything, also half a task, because nobody there can see unsaved edits. Push, then hand off now.";

// To a person, about the same thing again.
export const askAgain = (worker: Worker, text: string) => `The cloud worker on ${nameOf(worker)} was told once, and it came back for the same reason. What should happen?\n${text}`;
