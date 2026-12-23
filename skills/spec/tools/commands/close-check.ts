import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pendingSave } from "../publish/save-attempt";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import { defaultBranch, systemRunner, type Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { gatherCloseFacts, type CloseScope } from "../close/gather";
import { readClosePlan } from "../close/plan";
import { docOwner, splitUncommitted } from "../close/paths";
import { closeLine, closeSentence } from "../close/sentence";
import { closeVerdict, type CloseBlocker, type CloseFacts, type CloseVerdict } from "../close/verdict";
import { phasesToShip } from "../plan/delivery-history";
import { loadSettings } from "../playbook/settings";
import { ghClient } from "../pr/gh";
import { specLayout } from "../pr/groups";
import { laneBranches } from "../trees/prune-rules";
import { NO_DEFAULT_BRANCH } from "./push";

export const CLOSE_CHECK_USAGE = "close-check <spec-name> [--json] [--also <path>]…";

interface CloseRequest {
  spec: string;
  json: boolean;
  also: string[];
}

export function closeCheckReport(projectDir: string, args: readonly string[], runner: Runner = systemRunner, now = new Date()): string {
  const request = parseRequest(args);
  if (typeof request === "string") return request;
  const git = gitAt(projectDir, runner);
  const scope = closeScope(projectDir, request, { git, runner, now });
  if (typeof scope === "string") return `close-check: ${scope}`;
  if ("code" in scope) return report(request, { kind: "blocked", blocker: scope });
  const common = gitCommonDir(git);
  try {
    if (common.ok && pendingSave(common.value, scope.branch))
      return report(request, { kind: "blocked", blocker: { code: "unpushed", thing: "publication incomplete",
        next: "reconcile the original save before closing" } });
  } catch {
    return report(request, { kind: "blocked", blocker: { code: "unreadable", thing: "publication evidence",
      next: "preserve the checkout and verify the original save" } });
  }
  const facts = gatherCloseFacts({ git, gh: ghClient(projectDir, runner) }, scope);
  return report(request, closeVerdict(facts), alsoHere(facts));
}

function report(request: CloseRequest, verdict: CloseVerdict, also?: string): string {
  if (request.json) return JSON.stringify({ verdict, sentence: closeSentence(verdict), ...(also ? { alsoHere: also } : {}) });
  return [...(also ? [also] : []), closeLine(verdict), closeSentence(verdict)].join("\n");
}

export function closeScope(projectDir: string, request: CloseRequest, { git, runner, now }: { git: Git; runner: Runner; now: Date }): CloseScope | CloseBlocker | string {
  const folder = resolveSpec(projectDir, request.spec);
  if (typeof folder === "string") return folder;
  const head = git.out(["symbolic-ref", "-q", "HEAD"]);
  if (!head.ok || !head.value.startsWith("refs/heads/")) return "detached HEAD — check out a branch first";
  const branch = head.value.slice("refs/heads/".length);
  const originHead = git.out(["symbolic-ref", "-q", "refs/remotes/origin/HEAD"]);
  if (originHead.ok && !originHead.value.startsWith("refs/remotes/origin/")) return NO_DEFAULT_BRANCH;
  const main = originHead.ok ? originHead.value.slice("refs/remotes/origin/".length) : defaultBranch(projectDir, runner);
  if (!main) return NO_DEFAULT_BRANCH;
  const top = git.out(["rev-parse", "--show-toplevel"]);
  if (!top.ok) return top.reason;

  const settings = loadSettings(projectDir);
  const plan = readClosePlan(git, { projectDir, spec: folder.name, fetch: settings.board.record, now });
  if (!plan.ok) return { code: "unreadable", thing: plan.reason, next: "verify the current plan on origin before closing" };
  const { plans, readBoard } = plan.value;
  const joined = plans.joined(folder.name);
  const state = plans.state(folder);
  const { phases } = state;
  const layout = specLayout(state, joined?.spec.specBranch);
  const waiting = new Set(phasesToShip(phases, joined, plans.prs(folder.name)));
  const lane = laneBranches(new Map([[folder.name, layout]]), plans.prs).get(branch);
  const root = realpathSync(top.value);
  return {
    spec: folder.name,
    specDir: `${relative(root, realpathSync(folder.dir))}/`,
    // Not realpath: an --also path may be a deleted backlog file.
    also: request.also.map((path) => relative(root, resolve(realpathSync(projectDir), path))),
    branch,
    defaultBranch: main,
    docs: settings.docs,
    readBoard,
    layout,
    shipped: new Set(phases.filter((phase) => !waiting.has(phase)).map(({ id }) => id)),
    ...(lane ? { lane } : {}),
  };
}

function alsoHere(facts: CloseFacts): string | undefined {
  if (!facts.uncommitted.ok) return undefined;
  const { otherDocs, code } = splitUncommitted(facts.uncommitted.value, facts.specDir, facts.also);
  const owners = [...new Set(otherDocs.map(docOwner))];
  const parts = [
    ...(owners.length > 0 ? [`uncommitted docs of ${owners.join(", ")}`] : []),
    ...(facts.place === "main" && code.length > 0 ? [`${code.length} uncommitted code ${code.length === 1 ? "file" : "files"} in the main checkout`] : []),
  ];
  return parts.length > 0 ? `Also here: ${parts.join(" · ")} (not this session's to send)` : undefined;
}

function parseRequest(args: readonly string[]): CloseRequest | string {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      options: { json: { type: "boolean" }, also: { type: "string", multiple: true } },
      allowPositionals: true,
      strict: true,
    });
    const [spec, ...extra] = positionals;
    return spec === undefined || extra.length > 0 ? `usage: ${CLOSE_CHECK_USAGE}` : { spec, json: values.json === true, also: values.also ?? [] };
  } catch {
    return `usage: ${CLOSE_CHECK_USAGE}`;
  }
}
