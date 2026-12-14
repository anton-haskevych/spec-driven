import assert from "node:assert/strict";
import { hostname } from "node:os";
import { join } from "node:path";
import { changeIfUnchanged, readIfPresent } from "../../claims/atomic-file";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import type { BoardBinding } from "../../runtime/codex/board-invocation";
import { requestSnapshot } from "../../runtime/codex/export-request";
import { runJoinMaintenance } from "../../runtime/codex/join-maintenance";
import type { JoinPorts } from "../../runtime/codex/join-ports";
import type { Project } from "./join-project";

function decision(repo: Project["repo"], pin: BoardBinding["pin"], turn: { file: string; selectionId: string; reply: boolean }) {
  const saved = turn.reply ? readIfPresent(turn.file) : undefined;
  let expected = saved;
  const current = () => readIfPresent(turn.file) === expected && repo.git("rev-parse", "HEAD") === pin.head
    && repo.git("symbolic-ref", "HEAD") === pin.branch;
  const consume = (opening?: string) => {
    const spent = JSON.stringify({ spent: turn.selectionId });
    if (!(turn.reply ? saved : opening) || !current() || !changeIfUnchanged(turn.file, saved, spent)) return false;
    expected = spent;
    return current();
  };
  return { saved, current, consume };
}

function observations(p: Project, request: string[], writer: ManagedBoardDeps, reply: { question: string; answer: string }): JoinPorts {
  const { git, cwd, deps, generation, originKey, repo } = p;
  const { own } = deps;
  const common = join(cwd, ".git");
  const originalTurn = crypto.randomUUID();
  const file = join(common, originalTurn + ".json");
  const holder = { user: "spec-tests", host: hostname() };
  const { root: codexRoot, revision } = deps.installations[1]!.candidate;
  const claudeRoot = deps.installations[0]!.candidate.root;
  const executionPath = join(codexRoot, "skills/spec/SKILL.md");
  const unexpected = (): never => { p.unexpected.push(["native discovery"]); throw Error("unexpected discovery"); };
  let selectionId = originalTurn;
  const selection = () => ({ cwd, runtime: "codex" as const, own, codexRoot, claudeRoot, revision, selectionId });
  return {
    async bindBoardInvocation(stage) {
      selectionId = stage === "question" ? originalTurn : crypto.randomUUID();
      const pin = { head: repo.git("rev-parse", "HEAD"), branch: repo.git("symbolic-ref", "HEAD"),
        originKey, originalTurn, socket: [], floor: [], binding: "test" };
      const { saved, current, consume } = decision(repo, pin, { file, selectionId, reply: stage === "reply" });
      return {
        cwd, common, git, pin, holder, file, saved, catalogs: undefined, current, consume,
        deps: { runner: deps.runner, env: deps.env, readers: unexpected },
        input: { cwd, revision, executionPath, expectedOwn: own, read: unexpected },
        accepts: unexpected, explicit: unexpected, history: unexpected,
        active: {
          selectionId, originalTurn, executionPath, binding: pin.binding, priorApproval: unexpected, completedBoardApproval: unexpected,
          matchesQuestion: text => text === reply.question, matchesAnswer: text => text === reply.answer,
          matchesRequest: text => text === request.join(" "),
          refresh: async () => ({ ok: true, value: { ref: own, cwd, receipts: [] } }),
        },
      } satisfies BoardBinding;
    },
    async boardWriterSelection() { return { generation, selection: selection() }; },
    async bindBoardWriter(_input, skills, options) {
      assert(skills.includes("spec"));
      return { ok: true, git, bound: { ...writer, runner: options.runner }, read: unexpected,
        scope: { ...selection(), common, holder, executionPath } };
    },
  };
}

export function conversation(p: Project, request: string[], writer: ManagedBoardDeps = p.deps) {
  const reply = { question: "", answer: "" };
  const ports = observations(p, request, writer, reply);
  const run = (argv: string[]) => request[0] === "join"
    ? runJoinMaintenance(argv, undefined, ports) : requestSnapshot(argv, undefined, ports);
  return {
    async ask() {
      const draft = await run(request);
      assert(draft.ok && draft.value.kind === "question", JSON.stringify(draft));
      reply.question = draft.value.finalAnswer;
      return reply.question;
    },
    execute: () => run(request),
    preview: () => run(request),
    reply(text: string) {
      reply.answer = text;
      return run(["reply", request[0] === "join" ? "from-tree" : request.includes("--unjoin") ? "unjoin" : "export"]);
    },
  };
}
