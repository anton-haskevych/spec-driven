import { MERGE_HELPERS } from "./merge-questions";
import listed from "./retried-plans.json";
import { childrenOf, defined, fileOf, isFunction, type Context, type Node } from "./syntax";

// The plan of a board write runs again with each race it loses. One that asks Git or the network takes longer, loses the next race
// too, and asks once more. Evidence that asks doesn't fit by its type (AskingPlan in record/write.ts). This sees a Git.
// Not seen: what comes into the plan as a function from elsewhere, as `prepare` does in plan/revision/save.ts.

// Which argument is the plan.
const WRITES: Record<string, number> = { writeRecord: 1, writeSpecs: 2, writeRelease: 2 };
const GIT = /^(git|runner|asyncRunner|network)$/;
const ASKS_LATER = new Set(["gitAt", "gitHistory", "networkGit", "remoteGit", ...MERGE_HELPERS]);
const PLAN_TYPE = "RecordPlan", WAY_AROUND = "forSomebodyWaiting";

const ADVICE = "This asks Git or the network in the plan of a board write, and the plan runs again with each race it loses. Read it before the write, or take kept answers (kept in plan/spec-evidence.ts). "
  + "A command that somebody waits for stands in lint/retried-plans.json, with the reason.";

const allowed = new Map<string, { plans: number }>(Object.entries(listed));

function create(context: Context) {
  const file = fileOf(context), plans = new Set<Node>();
  const callee = (node: Node) => node.type === "CallExpression" ? node.callee?.name : undefined;
  const isPlanType = (annotation: Node | null | undefined) => annotation?.typeAnnotation?.typeName?.name === PLAN_TYPE;
  const valueOf = (name: Node): Node | undefined => {
    const definition = defined(context, name.name!, name);
    if (definition?.type === "VariableDeclarator") return definition.init ?? undefined;
    // A parameter is defined by its function, and nobody here knows what it is.
    return definition?.id?.name === name.name ? definition : undefined;
  };

  // The functions that an expression makes a plan of: itself, one it names, or those it wraps.
  function plansIn(given: Node | null | undefined): Node[] {
    if (!given) return [];
    if (isFunction(given)) return [given];
    if (given.type === "CallExpression") return given.arguments!.flatMap((each) => isFunction(each) || each.type === "Identifier" ? plansIn(each) : []);
    const value = given.type === "Identifier" ? valueOf(given) : undefined;
    return value && isFunction(value) ? [value] : [];
  }

  // Runs now, so a function in it is only made.
  const makesAsking = (node: Node): boolean => !isFunction(node) && (ASKS_LATER.has(callee(node) ?? "") || childrenOf(node).some(makesAsking));

  function asks(node: Node, seen = new Set<Node>()): boolean {
    if (seen.has(node)) return false;
    seen.add(node);
    if (node.type.startsWith("TS") && node.type !== "TSNonNullExpression" && node.type !== "TSAsExpression") return false;
    if (node.type === "Identifier") return GIT.test(node.name!) && !isLabel(node);
    const called = node.type === "CallExpression" && node.callee?.type === "Identifier" ? node.callee : undefined;
    if (called) {
      const value = valueOf(called);
      if (ASKS_LATER.has(called.name!) || (value && (isFunction(value) ? asks(value, seen) : makesAsking(value)))) return true;
    }
    return childrenOf(node).some((child) => asks(child, seen));
  }

  // `{ git: … }` names a field, and `world.git` is a Git.
  const isLabel = ({ parent, ...node }: Node) => parent.type === "Property" && parent.key?.name === node.name && !parent.computed && (parent.value as Node)?.name !== node.name;

  const add = (found: Node[]) => { for (const plan of found) plans.add(plan); };
  const typed = (node: Node) => {
    if (!isPlanType(node.returnType) || !node.body) return;
    if (!Array.isArray(node.body) && node.body.type !== "BlockStatement") return add(plansIn(node.body));
    add(returnedBy(node.body as Node).flatMap(plansIn));
  };
  const returnedBy = (node: Node): Node[] => node.type === "ReturnStatement" ? [node.argument].filter((each) => !!each) : isFunction(node) ? [] : childrenOf(node).flatMap(returnedBy);
  const around: Node[] = [];

  return {
    CallExpression(node: Node) {
      const name = callee(node) ?? "";
      if (name === WAY_AROUND) around.push(node);
      if (Object.hasOwn(WRITES, name)) add(plansIn(node.arguments?.[WRITES[name]!]));
    },
    VariableDeclarator(node: Node) { if (isPlanType(node.id?.typeAnnotation)) add(plansIn(node.init)); },
    ArrowFunctionExpression: typed,
    FunctionDeclaration: typed,
    FunctionExpression: typed,
    "Program:exit"() {
      const found = [...around, ...[...plans].filter((plan) => asks(plan))], here = found.length, may = allowed.get(file)?.plans ?? 0;
      if (here > may) context.report({ node: found[may]!, message: `${ADVICE} plans: ${here} here, ${may} listed.` });
      if (here < may) context.report({ node: context.sourceCode.ast, message: `One that asks less. ${here ? `Set plans to ${here}` : "Take it off"} for ${file} in lint/retried-plans.json.` });
    },
  };
}

export default { meta: { type: "problem", schema: [] }, create };
