import listed from "./merge-questions.json";
import { fileOf, moduleOf, type Context, type Node } from "./syntax";

// One place asks Git whether work merged and keeps the answer. On 2026-12-31 many did, and the same questions started 141 processes
// each half minute. Whoever else asks about commits stands in lint/merge-questions.json with the question.
// Not seen: `rev-list --not`, which mostly asks what isn't pushed, and two results of a plain `merge-base` that are compared.

const MERGED_WORK = {
  "plan/merge-evidence": ["gitMergeEvidence", "gitAncestry", "localHeads", "hasShipped"],
  "plan/spec-evidence": ["evidenceBySpec"],
  "plan/git-answers": ["answerBook"],
};
export const MERGE_HELPERS = Object.values(MERGED_WORK).flat();
const COMMITS = { "core/contains-commit": ["contains", "containsCommit", "provenIn"] };
const OWNERS = new Set([...Object.keys(MERGED_WORK), ...Object.keys(COMMITS)].map((path) => `${path}.ts`));
// They ask about commits of their own: did a push arrive, can the board's ref move on.
const OWN_COMMITS = /^(core|publish|record)\//;
const ASKING_WORDS = /^--(is-ancestor|(no-)?(merged|contains))\b/;

const ADVICE = "Did work merge? plan/git-answers.ts owns that answer and keeps it in the hub. In the background take it from plan/spec-evidence.ts, for a board from board/seen-merges.ts. "
  + "Somebody waits for this command, or it is another question about commits? Add this file with its question to lint/merge-questions.json.";

const questions = new Map(Object.entries<string>(listed));

function create(context: Context) {
  const file = fileOf(context);
  if (OWNERS.has(file)) return {};
  const helpers = new Map<string, readonly string[]>(Object.entries({ ...MERGED_WORK, ...(!OWN_COMMITS.test(file) && COMMITS) }));
  const asks: Node[] = [];
  const loads = (node: Node, source: unknown, names?: (string | undefined)[]) => {
    const asking = helpers.get(moduleOf(file, source));
    if (asking && (!names || names.some((name) => name && asking.includes(name)))) asks.push(node);
  };
  const says = (node: Node, text: unknown) => { if (!OWN_COMMITS.test(file) && typeof text === "string" && ASKING_WORDS.test(text)) asks.push(node); };
  return {
    ImportDeclaration(node: Node) {
      if (node.importKind === "type") return;
      const specifiers = node.specifiers?.filter((each) => each.importKind !== "type") ?? [];
      loads(node, node.source?.value, specifiers.some(({ type }) => type === "ImportNamespaceSpecifier") ? undefined : specifiers.map(({ imported }) => imported?.name));
    },
    ExportNamedDeclaration(node: Node) {
      if (node.source && node.exportKind !== "type") loads(node, node.source.value, node.specifiers?.filter((each) => each.exportKind !== "type").map(({ local }) => local?.name));
    },
    ExportAllDeclaration(node: Node) { if (node.exportKind !== "type") loads(node, node.source?.value); },
    ImportExpression(node: Node) { loads(node, node.source?.value); },
    Literal(node: Node) { says(node, node.value); },
    TemplateElement(node: Node) { says(node, (node.value as { raw: string }).raw); },
    "Program:exit"() {
      const [first] = asks;
      if (first && !questions.has(file)) context.report({ node: first, message: ADVICE });
      if (!first && questions.has(file)) context.report({ node: context.sourceCode.ast, message: `It no longer asks about commits. Take ${file} off lint/merge-questions.json.` });
    },
  };
}

export default { meta: { type: "problem", schema: [] }, create };
