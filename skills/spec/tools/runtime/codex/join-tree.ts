import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sessionBinding } from "../../commands/managed-board";
import { verifyJoinRefs } from "../../commands/managed-join";
import { committedDocuments } from "../../commands/managed-pickup";
import { isRecord } from "../../core/frontmatter";
import { isGateItem } from "../../core/gate";
import { parseJson } from "../../core/json";
import { NETWORK } from "../../core/remote-push";
import { resolveSpec } from "../../core/spec-folders";
import { checkEvidence } from "../../phases/tick";
import { bannerLine } from "../../plan/banner";
import { boardBase } from "../../plan/board-base";
import { prBranch, prGroupOf } from "../../plan/docs/pr-doc";
import { specPlanProblems } from "../../plan/docs/spec-plan";
import { entryTasks, taskKey } from "../../plan/entry-tasks";
import { matchingIndexes } from "../../plan/join-tasks";
import { fromTreePlan } from "../../plan/join-from-tree";
import { validateRecordDoc } from "../../plan/kinds";
import type { JoinedPlan } from "../../plan/state-source";
import { SETTINGS_FILE } from "../../playbook/settings";
import { questionsOn } from "../../questions/on-phase";
import { planWrites } from "../../record/plan-writes";
import { writeRecord } from "../../record/write";
import { sessionFactsOf, treeFolder } from "../../sessions/facts";
import { readSessionDoc, sessionDocPath, SESSIONS_FOLDER } from "../../sessions/session-doc";
import { canStamp, withStamp } from "../../sessions/stamp";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { writerSessionRefusal } from "../writer-state";
import { clearQueue } from "./field-request-guard";
import type { Maintenance } from "./join-maintenance";
import { unclaimed } from "./phase-structure-source";

const answer = "Yes, record these ticks";
const stale = { ok: false, reason: "Verify this published branch, matching ordinary tasks, current plan and original registration." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function matchingTicks(plan: JoinedPlan, read: (file: string) => string | undefined, branch: string) {
  const matches = new Set<string>();
  if (specPlanProblems(plan.spec, plan.phases).length) return;
  for (const phase of plan.phases) {
    const entries = entryTasks(read(phase.file) ?? "");
    const keys = phase.tasks.map(task => taskKey(task.text));
    for (const entry of entries.filter(item => item.done)) {
      const candidates = matchingIndexes(keys, entry);
      if (candidates.length > 1) return;
      const [index] = candidates;
      if (index === undefined) continue;
      const task = phase.tasks[index];
      if (!task || task.done) continue;
      if (phase.gate || phase.deployed || phase.parks?.length || task.gate || task.unpushed || isGateItem(task.text) || entry.gate
        || checkEvidence(phase, task.text, entry.evidence) || entries.some(other => other !== entry && matchingIndexes(keys, other).includes(index))
        || questionsOn(plan, phase.id).some(q => !q.answer || q.kind === "gate")
        || (phase.code && branch !== prBranch(plan.spec.name, prGroupOf(phase)))) return;
      matches.add(task.id);
    }
  }
  return plan.phases.flatMap(phase => phase.tasks.flatMap(task => matches.has(task.id) ? [task.id] : []));
}

async function source(state: Maintenance, plan: JoinedPlan) {
  const { bound, writer: { git }, base } = state;
  const { cwd, pin } = bound;
  const spec = plan.spec.name;
  const folder = resolveSpec(cwd, spec);
  const published = await boardBase(git, base.defaultBranch, "a tick import");
  if (typeof folder === "string" || !published.ok || published.value.tip !== base.main) return;
  const dir = relative(cwd, folder.dir);
  const progress = join(dir, "progress.md");
  const main = committedDocuments(git, published.value.projectDir, base.main, [SETTINGS_FILE, progress]);
  if (!main?.get(progress)?.split("\n").includes(bannerLine(plan.spec.joinedAt.slice(0, 10)))) return;
  if (plan.phases.some(p => !/^phases\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\.md|\/plan\.md)$/.test(p.file))) return;
  const paths = [SETTINGS_FILE, join(dir, "CLAUDE.md"), ...plan.phases.map(p => join(dir, p.file))];
  const files = committedDocuments(git, cwd, pin.head, paths);
  if (!files || !pin.branch.startsWith("refs/heads/") || pin.branch === "refs/heads/" + base.defaultBranch) return;
  const current = () => {
    const branch = git.out(["ls-remote", "--refs", "origin", pin.branch], NETWORK);
    const staged = git.run(["--literal-pathspecs", "diff", "--cached", "--quiet", "--no-ext-diff", "--no-textconv", pin.head, "--", ...paths]);
    return branch.ok && branch.value === pin.head + "\t" + pin.branch && !staged.code && !staged.stderr && bound.current()
      && clearQueue(bound.common) && unclaimed(git, spec) && verifyJoinRefs(git, base, base.main).ok
      && isDeepStrictEqual(files, committedDocuments(git, cwd, pin.head, paths));
  };
  return { current, read: (file: string) => files.get(join(dir, file)) };
}

export async function joinTree(state: Maintenance, plan: JoinedPlan) {
  const { writer, bound, base, port, view } = state;
  const { git, scope, bound: deps } = writer;
  const { own, cwd, holder } = scope;
  const { active, pin } = bound;
  const spec = plan.spec.name;
  const saved = parseJson(bound.saved ?? "");
  const proposedAt = bound.saved && isRecord(saved) ? saved.proposedAt : deps.now().toISOString();
  if (typeof proposedAt !== "string") return stale;
  const now = new Date(proposedAt);
  if (now.toISOString() !== proposedAt || now > deps.now()) return stale;
  const copy = await source(state, plan);
  if (!copy || !copy.current()) return stale;
  const tree = treeFolder(git, cwd);
  const facts = sessionFactsOf(git, own, tree, holder.host);
  const path = sessionDocPath(own);
  const prior = view.version(path);
  if (!facts?.branch || facts.who !== holder.user || !canStamp(view, facts, now)) return stale;
  const registration = readSessionDoc(view.doc(path)).doc;
  if (prior && (registration?.mode !== "execute" || registration.spec !== spec || registration.tree !== tree
    || registration.branch !== facts.branch || registration.planVersion !== plan.spec.planVersion)) return stale;
  if (view.paths().some(p => p !== path && p.startsWith(SESSIONS_FOLDER)
    && (readSessionDoc(view.doc(p)).doc?.spec ?? spec) === spec)) return stale;
  const matches = matchingTicks(plan, copy.read, facts.branch);
  if (!matches) return stale;
  if (!matches.length) return bound.saved || !(await active.refresh()).ok || !copy.current()
    || !verifyJoinRefs(git, base, base.main, base.recordSha).ok ? stale : { ok: true, value: { kind: "unchanged" } } as const;
  let ticked: string[] = [];
  const actor = { ref: own, host: holder.host };
  const operation = fromTreePlan({ spec, session: own.id, actor, read: copy.read, tree, head: pin.head, at: proposedAt }, ids => ticked = ids);
  const intent = withStamp(operation, () => facts, now)(view);
  if (!("ops" in intent) || !isDeepStrictEqual(matches, ticked)) return stale;
  const preview = planWrites(view, intent.ops, validateRecordDoc, intent.alongside);
  if (preview.kind !== "planned" || !preview.versions[path]) return stale;
  const key = digest([pin, { ...scope, selectionId: pin.originalTurn }, base, prior, proposedAt, preview.changes]);
  const question = [
    "Record " + spec + " tasks " + ticked.join(", ") + " as done from origin/" + facts.branch + " at " + pin.head + "?",
    "Import as " + JSON.stringify(holder.user) + " in " + JSON.stringify(cwd) + ". Leave files and branches unchanged.",
    prior ? "Keep this registration." : "End only the new temporary registration after verification.",
    "Board " + base.recordSha + " · origin/" + base.defaultBranch + " " + base.main + " · Proposal " + key.slice(0, 16),
    ...preview.changes.map(change => change.path + "\n" + change.text),
    'Reply exactly "' + answer + '" to confirm.',
  ].join("\n\n");
  const receipt = JSON.stringify({ spec, option: "--from-tree", proposedAt, fingerprint: digest([key, question]) });
  if (Buffer.byteLength(question) > 65536 || !(await active.refresh()).ok || !copy.current()
    || !verifyJoinRefs(git, base, base.main, base.recordSha).ok) return stale;
  if (bound.saved ? bound.saved !== receipt || !active.matchesQuestion(question) || !active.matchesAnswer(answer)
    : active.selectionId !== pin.originalTurn) return stale;
  return withWorkspaceLease<{ kind: "recorded"; sha: string; ticked: string[]; registration: "kept" | "ended" | "pending" }>(
    cwd, deps.runner, async verifyLease => {
      const session = sessionBinding({ ...deps, projectDir: cwd, verifyLease }, base.generation, deps);
      const verify = () => copy.current() && isDeepStrictEqual(facts, sessionFactsOf(git, own, tree, holder.host))
        ? session.verifyLease() : stale;
      const current = async () => {
        const snapshot = await deps.refreshSessions();
        return snapshot.ok && !writerSessionRefusal(git, { projectDir: cwd, own, sources: session.sources, snapshot: snapshot.value, rollback: false })
          && (await active.refresh()).ok && verify().ok;
      };
      if (!await current() || !bound.consume(bound.saved ? undefined : receipt)) return stale;
      const options = { boardSession: { ...session, verifyLease: verify }, validate: validateRecordDoc };
      const written = await writeRecord({
        ...port, commit: (tip, changes, message) => isDeepStrictEqual(changes, preview.changes)
          && isDeepStrictEqual(tip, view.tip) ? port.commit(tip, changes, message) : stale,
      }, fresh => isDeepStrictEqual(fresh.tip, view.tip) ? intent : { refused: stale.reason }, options);
      if (written.kind !== "landed") return { ok: false, reason: "Tick import unconfirmed. Verify origin before retrying." };
      const sha = written.tip;
      const version = written.versions[path];
      const value = { kind: "recorded", sha, ticked } as const;
      if (prior) return { ok: true, value: { ...value, registration: "kept" } };
      const pending = { ok: true, value: { ...value, registration: "pending" } } as const;
      try {
        if (!version || version !== preview.versions[path] || !await current()) return pending;
        const ended = await writeRecord(port, fresh => fresh.tip.kind === "at" && fresh.tip.sha === sha && fresh.version(path) === version
          ? { ops: [{ op: "delete", path, ifVersion: version }], message: "record: end tree import session" }
          : { refused: stale.reason }, options);
        return ended.kind === "landed" && isDeepStrictEqual(port.fetchTip(), { kind: "at", sha: ended.tip })
          ? { ok: true, value: { ...value, registration: "ended" } } : pending;
      } catch { return pending; }
    });
}
