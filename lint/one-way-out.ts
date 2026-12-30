import { gitCommand } from "../skills/spec/tools/core/git-process";
import { LOCAL_VERBS } from "../skills/spec/tools/core/local-verbs";
import exceptions from "./exceptions.json";

// Commands read and save in the hub. Only the sync, publishing and the host adapters go out from here, and what
// lint/exceptions.json lists.
export const ADAPTERS = /^(sync|publish|runtime\/(claude|codex))\/|^(core\/(git|run|run-in-terminal|remote-git|remote-push|bring-commit)|record\/ref)\.ts$/;

export type Way = "remote" | "process";

const REMOTE_VERBS = new Set(["push", "fetch", "pull", "clone", "ls-remote"]);
const LOCAL = new Set<string>(LOCAL_VERBS);

// Where a list of words leads. "" stands for a word that isn't written out. `run`: somebody runs it, so a first word that
// no local Git knows is another program.
export function wayOf(words: readonly string[], run: boolean): Way | undefined {
  if (!run && words.length < 2) return;
  if (words[0] === "gh") return "remote";
  const [verb = "", next] = gitCommand(words[0] === "git" ? words : ["git", ...words]);
  if (REMOTE_VERBS.has(verb) || (verb === "remote" && next === "update")) return "remote";
  return run && verb && !LOCAL.has(verb) ? "process" : undefined;
}

const ADVICE: Record<Way, string> = {
  remote: "This waits for GitHub. Read from the hub with readPlansAt or readShared and save through recordPortsOf. What has to stay live uses RemoteGit in sync/ or publish/. Last resort: lint/exceptions.json, with the reason.",
  process: "This starts a program. Git in this clone goes through gitAt, an app through its adapter in runtime/, work in the background through sync/. Last resort: lint/exceptions.json, with the reason.",
};

interface Node {
  type: string;
  parent: Node;
  value?: unknown;
  name?: string;
  callee?: Node;
  object?: Node;
  property?: Node;
  arguments?: Node[];
  elements?: (Node | null)[];
  specifiers?: { imported?: Node }[];
}

interface Scope {
  set: Map<string, { defs: unknown[] }>;
  upper: Scope | null;
}

interface Context {
  filename: string;
  sourceCode: { ast: Node; getScope(node: Node): Scope };
  report(finding: { node: Node; message: string }): void;
}

const PREPARED_SQL = /^(query|prepare)$/;

// A list that is the first argument of `run` or `out`, unless a prepared SQL statement runs it.
function isRun(list: Node): boolean {
  const { callee, arguments: given } = list.parent;
  if (list.parent.type !== "CallExpression" || given?.[0] !== list) return false;
  const name = callee?.name ?? callee?.property?.name;
  return (name === "run" || name === "out") && !PREPARED_SQL.test(callee?.object?.callee?.property?.name ?? "");
}

function isGlobal(name: string, from: Scope): boolean {
  for (let scope: Scope | null = from; scope; scope = scope.upper) if (scope.set.get(name)?.defs.length) return false;
  return true;
}

// Words that somebody handed over, behind "git" alone. A Git types them.
const hidesWords = ({ elements = [] }: Node) => elements[0]?.value === "git" && elements[1]?.type === "SpreadElement";

// networkGit(git).run([…]) counts once, by its name.
const isNetworkRun = ({ parent }: Node) => parent.type === "CallExpression" && parent.callee?.object?.callee?.name === "networkGit";

const wordsOf = ({ elements = [] }: Node) => elements.map((word) => typeof word?.value === "string" ? word.value : "");

const listed = new Map<string, { remote?: number; process?: number }>(Object.entries(exceptions.counts));

function create(context: Context) {
  const file = context.filename.split("/skills/spec/tools/")[1] ?? "";
  if (ADAPTERS.test(file)) return {};
  const found: Record<Way, Node[]> = { remote: [], process: [] };
  const remote = (node: Node) => void found.remote.push(node), starts = (node: Node) => void found.process.push(node);
  return {
    ArrayExpression(node: Node) {
      const isRunHere = isRun(node);
      if (isRunHere && hidesWords(node)) return remote(node);
      const way = isNetworkRun(node) ? undefined : wayOf(wordsOf(node), isRunHere);
      if (way) found[way].push(node);
    },
    'CallExpression[callee.name="fetch"]'(node: Node) {
      if (isGlobal("fetch", context.sourceCode.getScope(node))) remote(node);
    },
    "CallExpression[callee.name=/^(remoteGit|networkGit)$/]": remote,
    // They ask origin or push for whoever calls them.
    "CallExpression[callee.name=/^(pinDefault|pinBranch|bringCommit|leasePush|leasePushRun|fetchClaims|boardBase|askedTips|askedOrigin)$/]": remote,
    // What reads the hub has a variant beside it that waits.
    "CallExpression[callee.name=/^(readPlansNow|originPlans|publishedPlansNow)$/]": remote,
    'CallExpression[callee.property.name="fetchTip"]': remote,
    'Property[key.name="from"][value.value="origin"]': remote,
    'MemberExpression[object.name="Bun"][property.name=/^spawn(Sync)?$/]': starts,
    'TaggedTemplateExpression[tag.object.name="Bun"][tag.property.name="$"]': starts,
    "ImportDeclaration[source.value=/^(node:)?child_process$/]": starts,
    'ImportDeclaration[source.value="bun"]'(node: Node) {
      if (node.specifiers?.some(({ imported }) => /^(\$|spawn|spawnSync)$/.test(imported?.name ?? ""))) starts(node);
    },
    "Program:exit"() {
      for (const way of ["remote", "process"] as const) {
        const here = found[way].length, may = listed.get(file)?.[way] ?? 0;
        if (here > may) context.report({ node: found[way][may]!, message: `${ADVICE[way]} ${way}: ${here} here, ${may} listed.` });
        if (here < may) context.report({ node: context.sourceCode.ast, message: `One way out less. ${here ? `Set ${way} to ${here}` : `Take ${way} off`} for ${file} in lint/exceptions.json.` });
      }
    },
  };
}

export default { meta: { name: "spec-driven" }, rules: { "one-way-out": { meta: { type: "problem", schema: [] }, create } } };
