import { join } from "node:path";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import type { Git } from "../../core/git";
import type { ReviewCheck } from "./author-review-check";
import type { Pickup } from "./pickup-state";
import type { PlanningPrompt } from "./planning-decisions";
import { creationFiles } from "./planning-entry-local";
import type { planningSelection } from "./planning-entry-native";
import { creationProposal } from "./planning-proposal";
import { committedSpinOffMaterial, researchProposal } from "./planning-spin-off";
import type { ProbeRpc } from "./probe-rpc";
import { history } from "./review-history";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { planningTimeline, preceding, type Revisions } from "./planning-presentation";
import { selectedSkill } from "./writer-selection";

type Selection = Pick<NonNullable<Awaited<ReturnType<typeof planningSelection>>>,
  "turns" | "endpoint" | "plugin" | "message" | "skillPath"> & { reviewRoute?: string; revisions?: Revisions };

function read(git: Git, ...args: string[]) {
  const result = git.run(args);
  if (result.code || result.stderr) throw Error("Cannot read local plan");
  return result.stdout;
}

// Rebuild the two planning-entry proposals from immutable Git objects. The
// author's answers and final messages are evidence, never the expected draft.
export function reviewInvitation(git: Git, spec: string, head: string, selection: Selection) {
  const { turns } = selection;
  const [prep, research, create] = turns;
  if (!prep || !research || !create || !fullCommit(head)) return;
  const parent = read(git, "rev-parse", "--verify", head + "^").trim();
  const prefix = "docs/specs/" + spec + "/";
  const brief = prefix + "product-brief.md";
  const subject = read(git, "rev-parse", "--verify", parent + ":" + brief).trim();
  const saved = read(git, "log", "-1", "--format=%H", parent, "--", brief).trim();
  if (![parent, subject, saved].every(fullCommit)) return;
  const paths = read(git, "diff", "--no-renames", "--name-only", "-z", parent, head, "--").split("\0");
  if (paths.pop() !== "" || paths.some(path => !path.startsWith(prefix))) return;
  const draft = creationFiles(spec, paths.map(path => ({
    path: path.slice(prefix.length), text: read(git, "cat-file", "blob", head + ":" + path),
  })));
  if (!draft) return;
  const material = committedSpinOffMaterial(git, spec, parent);
  const prompts: PlanningPrompt[] = [
    { step: "research", ...preceding(selection.revisions, "research"), subject, questionTurn: prep, turn: research,
      proposal: researchProposal(selection, saved, read(git, "cat-file", "blob", subject), material) },
    { step: "create", ...preceding(selection.revisions, "create"), subject: parent, questionTurn: research, turn: create,
      proposal: creationProposal(draft) },
  ];
  const invitation = { step: "invite-review", subject: head, questionTurn: create,
    proposal: (selection.reviewRoute ? "Private Codex review with inherited permissions. No publication. Route " + selection.reviewRoute + "\n" : "")
      + "The local plan is ready. A fresh reviewer will run the whole-spec council and five specialist reviews. No implementation." } as const;
  if (turns[3]) prompts.push({ ...invitation, turn: turns[3] });
  return { prompts, invitation, prepHead: parent };
}

// planningSelection requires the active author. For the successor, recover
// only the selection pins. review-entry verifies the idle root and all
// completed turns against these independently reconstructed questions.
export async function reservedSelection(rpc: ProbeRpc, endpoint: string, p: Pickup, check: ReviewCheck): Promise<Selection | undefined> {
  const { outgoing: threadId, root } = p;
  check.stage = "author-turns";
  const rows = await history(rpc, p, threadId, "author");
  const { turns, revisions } = planningTimeline({ cwd: p.cwd, spec: p.spec, author: { id: threadId, source: LOCAL_CODEX } }, rows);
  if (turns.length !== 4 && !(p.publishedPlan && turns.length === 6)) return;
  check.stage = "author-message";
  const first = await rpc.request("thread/items/list", { threadId, turnId: turns[0], sortDirection: "asc", limit: 1 });
  if (!first.ok || !isRecord(first.value) || !Array.isArray(first.value.data) || first.value.data.length !== 1) return;
  const [row] = first.value.data;
  if (!isRecord(row) || row.turnId !== turns[0] || !isRecord(row.item) || row.item.type !== "userMessage"
    || typeof row.item.id !== "string") return;
  check.stage = "author-skill";
  const skillPath = selectedSkill(row.item.content, root);
  if (skillPath !== join(root, "skills/spec/SKILL.md") && skillPath !== join(root, "skills/spec-prep/SKILL.md")) return;
  if (p.publishedPlan) {
    const content = row.item.content;
    const expected = skillPath === join(root, "skills/spec/SKILL.md") ? "prep " + p.spec : p.spec;
    if (!Array.isArray(content) || content.length !== 2 || content[0]?.type !== "text" || content[0].text !== expected) return;
  }
  const installed = await check.installed("author-catalog", rpc, p, skillPath);
  if (installed.ok && installed.value.root === root)
    return { turns, revisions, endpoint, plugin: installed.value.id, message: row.item.id, skillPath };
}
