import { Lang, parse, type SgNode } from "@ast-grep/napi";
import { dirname, join } from "node:path";
import { literal, tokens } from "./real-git/debt-scan-syntax";

export const runtime = new Bun.Glob("skills/**/tools/**/*.ts");

export function runtimeSource(path: string) {
  return runtime.match(path) && !path.includes("/tests/");
}

function enclosingFunction(node: SgNode) {
  return node.ancestors().find(parent => parent.field("parameters") || parent.is("arrow_function"));
}

function pipedStream(call: SgNode) {
  const stream = call.field("function")?.field("object")?.field("arguments")?.namedChildren()[0];
  const name = stream?.field("object");
  const pipe = stream?.field("property")?.text();
  if (!stream || !name?.is("identifier") || (pipe !== "stdout" && pipe !== "stderr")) return;
  const block = call.ancestors().find(parent => parent.is("statement_block") || parent.is("program"));
  if (!block || enclosingFunction(call)?.id() !== enclosingFunction(block)?.id()) return;
  for (const statement of block.namedChildren()) {
    if (statement.range().start.index >= call.range().start.index) break;
    if (!statement.is("lexical_declaration") || statement.children()[0]?.text() !== "const") continue;
    const declaration = statement.namedChildren()[0];
    if (declaration?.field("name")?.text() !== name.text()) continue;
    const spawn = declaration.field("value");
    if (spawn?.field("function")?.text() !== "Bun.spawn") return;
    const options = spawn.field("arguments")?.namedChildren().at(-1);
    if (!options?.is("object")) return;
    const fields = options.namedChildren().filter(node => !node.is("comment"));
    if (!fields.every(field => field.is("pair") && field.field("key")?.is("property_identifier"))) return;
    const output = fields.filter(field => field.field("key")?.text() === pipe);
    if (output.length === 1 && literal(output[0]?.field("value")) === "pipe") return stream.text() + ".text()";
  }
}

function utf8Call(node: SgNode | null, arity: number) {
  const args = node?.field("arguments")?.namedChildren();
  return args && (args.length === arity || (args.length === arity + 1 && literal(args[arity]) === "utf8"));
}

function stringGuard(condition: SgNode | null, name: string): boolean {
  if (!condition) return false;
  if (condition.field("operator")?.text() !== "||") return tokens(condition) === `typeof ${name} !== "string"`;
  return stringGuard(condition.field("right"), name) || stringGuard(condition.field("left"), name);
}

function unicodeCheck(node: SgNode) {
  const operator = node.field("operator")?.text();
  if (operator !== "===" && operator !== "!==") return;
  const read = node.field("left");
  const name = node.field("right");
  if (!name?.is("identifier") || read?.field("function")?.field("property")?.text() !== "toString" || !utf8Call(read, 0)) return;
  const from = read.field("function")!.field("object");
  if (from?.field("function")?.text() !== "Buffer.from" || !utf8Call(from, 1)
    || from.field("arguments")?.namedChildren()[0]?.text() !== name.text()) return;
  const parameters = enclosingFunction(node)?.field("parameters");
  const typed = parameters?.namedChildren().some(p => p.field("pattern")?.text() === name.text()
    && p.field("type")?.namedChildren()[0]?.text() === "string");
  const parent = node.parent();
  const guarded = parent?.field("right")?.id() === node.id() && parent.field("operator")?.text() === "||"
    && stringGuard(parent.field("left"), name.text());
  if (typed || guarded)
    return (operator === "!==" ? "!" : "") + name.text() + ".isWellFormed()";
}

function duplicateHelper(path: string, fn: SgNode) {
  const params = fn.field("parameters")?.namedChildren();
  const param = params?.[0]?.field("pattern");
  if (params?.length !== 1 || !param?.is("identifier")) return;
  const name = param.text();
  const statements = fn.field("body")?.namedChildren().filter(node => !node.is("comment"));
  if (statements?.length !== 1) return;
  const statement = statements[0]!;
  if (!statement.is("try_statement") && !statement.is("return_statement")) return;
  const body = tokens(statement).replaceAll(" ;", "");
  if (path !== "skills/spec/tools/core/json.ts"
    && body === `try { return JSON . parse ( ${name} ) } catch { return undefined }`) return "parseJson from core/json";
  if (path !== "skills/spec/tools/core/frontmatter.ts"
    && body === `return typeof ${name} === "object" && ${name} !== null && ! Array . isArray ( ${name} )`) return "isRecord from core/frontmatter";
}

function checkoutPairs(root: SgNode, path: string, report: (node: SgNode, fix: string) => void) {
  const imported = root.findAll({ rule: { kind: "import_statement" } }).some(statement =>
    join(dirname(path), literal(statement.field("source")) ?? "") === "skills/spec/tools/core/git"
    && statement.findAll({ rule: { kind: "import_specifier" } }).some(spec => spec.text() === "gitCommonDir"));
  if (!imported) return;
  for (const common of root.findAll({ rule: { pattern: "const $DIR = gitCommonDir($GIT)" } })) {
    const git = common.getMatch("GIT");
    if (!git?.is("identifier")) continue;
    const top = git.text() + ' . out ( [ "rev-parse" , "--show-toplevel" ] )';
    for (const next of [common.prev(), common.next()]) {
      if (!next?.is("lexical_declaration") || next.namedChildren().length !== 1) continue;
      if (tokens(next.namedChildren()[0]?.field("value")) === top)
        report(common, "checkoutPaths(" + git.text() + ") from core/git");
    }
  }
}

export function contributorChecks(path: string, source: string): string[] {
  if (!runtimeSource(path) || !["Response", "Buffer", "JSON", "isArray", "gitCommonDir"].some(name => source.includes(name))) return [];
  const root = parse(Lang.TypeScript, source).root();
  const findings = new Set<string>();
  function report(node: SgNode, fix?: string) {
    if (fix) findings.add(path + ":" + (node.range().start.line + 1) + " Use " + fix);
  }
  if (source.includes("Response")) {
    for (const call of root.findAll({ rule: { pattern: "new Response($CHILD.$PIPE).text()" } })) report(call, pipedStream(call));
  }
  if (source.includes("Buffer")) {
    for (const node of root.findAll({ rule: { kind: "binary_expression" } })) report(node, unicodeCheck(node));
  }
  if (source.includes("JSON") || source.includes("isArray")) {
    for (const fn of root.findAll({ rule: { kind: "function_declaration" } })) report(fn, duplicateHelper(path, fn));
  }
  if (source.includes("gitCommonDir")) checkoutPairs(root, path, report);
  return [...findings];
}
