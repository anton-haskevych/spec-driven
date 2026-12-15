import type { SgNode } from "@ast-grep/napi";
import type { Source } from "./debt-scan-imports";

interface Binding { name: string; file?: string }
type Bindings = Map<string, { start: number; end: number; value: Binding }[]>;
const processModule = /^(node:)?child_process$/;

function bind(bindings: Bindings, key: string, value: Binding, scope?: SgNode | null) {
  const range = scope?.range();
  if (!bindings.has(key)) bindings.set(key, []);
  bindings.get(key)!.push({ start: range?.start.index ?? 0, end: range?.end.index ?? Infinity, value });
}

export function literal(node: SgNode | null | undefined) {
  if (node?.is("string") || (node?.is("template_string") && !node.text().includes("${"))) return node.text().slice(1, -1);
}

export function callee(node: SgNode | null): string {
  if (!node) return "";
  if (node.is("identifier")) return node.text();
  if (node.is("parenthesized_expression")) return callee(node.namedChildren()[0] ?? null);
  if (node.is("call_expression")) {
    const fn = callee(node.field("function"));
    return fn === "require" && processModule.test(literal(node.field("arguments")?.namedChildren()[0]) ?? "")
      ? "child_process" : fn;
  }
  if (node.is("member_expression") || node.is("subscript_expression")) {
    const member = node.field("property")?.text() ?? literal(node.field("index")) ?? "?";
    return callee(node.field("object")) + "." + member;
  }
  return "";
}

export function resolve(name: string, bindings: Bindings, site: SgNode): Binding {
  const [first, ...rest] = name.split(".");
  const aliases = bindings.get(first!);
  if (!aliases) return { name };
  const at = site.range().start.index;
  const binding = aliases.findLast(row => row.start <= at && at < row.end)?.value;
  if (!binding) return { name };
  const prefix = binding.name === "*" ? [] : [binding.name];
  return { file: binding.file, name: [...prefix, ...rest].join(".") };
}

export function bindingsOf(imports: SgNode[], declarations: SgNode[], source: Source) {
  const bindings: Bindings = new Map();
  for (const statement of imports) {
    if (/^import\s+type\b/.test(statement.text())) continue;
    const specifier = literal(statement.field("source"));
    if (!specifier) continue;
    const file = source.imports.get(specifier);
    for (const item of statement.findAll({ rule: { kind: "import_specifier" } })) {
      if (/^type\s/.test(item.text())) continue;
      const name = item.field("name")!.text();
      bind(bindings, item.field("alias")?.text() ?? name,
        { name: processModule.test(specifier) ? "child_process." + name : name, file });
    }
    const ns = statement.find({ rule: { kind: "namespace_import" } })?.namedChildren()[0];
    const defaultImport = statement.namedChildren()[0]?.namedChildren().find(node => node.is("identifier"));
    if (processModule.test(specifier) && defaultImport) bind(bindings, defaultImport.text(), { name: "child_process" });
    if (ns) bind(bindings, ns.text(), { name: specifier === "bun" ? "Bun" : processModule.test(specifier) ? "child_process" : "*", file });
  }
  // A binding is visible only inside the block that declared it. Resolve aliases
  // at their declaration so a later name can follow a chain of constants.
  for (const decl of declarations) {
    const value = decl.field("value");
    if (!value || !["identifier", "member_expression", "subscript_expression", "call_expression"].includes(String(value.kind()))) continue;
    const base = callee(value);
    if (!base || (value.is("call_expression") && base !== "child_process")) continue;
    const name = decl.field("name");
    const scope = decl.parent()?.parent();
    if (name?.is("object_pattern")) {
      for (const item of name.namedChildren()) {
        const key = item.field("key") ?? item;
        const local = item.field("value") ?? key;
        bind(bindings, local.text(), resolve(base + "." + key.text(), bindings, decl), scope);
      }
    } else if (name?.is("identifier") && decl.parent()?.child(0)?.is("const")) {
      bind(bindings, name.text(), resolve(base, bindings, decl), scope);
    }
  }
  return bindings;
}

// Syntax tokens keep operators and string content, but ignore formatting, comments
// and unrelated callback bodies. Expensive operations inside a callback get their own row.
export function tokens(node: SgNode | null | undefined): string {
  if (!node || node.is("comment")) return "";
  if (node.is("arrow_function") || node.is("function_expression")) return "<callback>";
  if (node.is("string")) return JSON.stringify(literal(node));
  if (node.isLeaf()) return node.text();
  return node.children().map(tokens).filter(Boolean).join(" ");
}

export function argument(node: SgNode | undefined, bindings: Bindings) {
  return node?.is("identifier") ? resolve(node.text(), bindings, node).name : tokens(node);
}

const scopes = /^(?:test|it|describe|beforeAll|beforeEach|afterAll|afterEach)(?:\.|$)/;
const loops = new Set(["for_statement", "for_in_statement", "while_statement", "do_statement"]);

export function context(node: SgNode, bindings: Bindings) {
  const labels: string[] = [];
  const repeats: string[] = [];
  let owner: string | undefined;
  let inCase = false;
  for (const parent of node.ancestors()) {
    if (parent.is("call_expression")) {
      const fn = parent.field("function");
      const name = resolve(callee(fn), bindings, parent).name;
      if (scopes.test(name)) {
        inCase = true;
        const first = parent.field("arguments")?.namedChildren().find(n => !n.is("comment"));
        labels.push(/^(?:test|it|describe)\b/.test(name) ? name + " " + tokens(first) : name);
        if (fn?.is("call_expression")) repeats.push(tokens(fn));
      } else if (/\.(?:map|forEach|flatMap|reduce)$/.test(name)) repeats.push(tokens(fn));
    } else if (loops.has(String(parent.kind()))) {
      const body = parent.field("body")?.id();
      repeats.push(parent.children().filter(n => n.id() !== body).map(tokens).filter(Boolean).join(" "));
    } else {
      const fn = parent.is("function_declaration") || parent.is("method_definition")
        ? parent.field("name")
        : (parent.is("arrow_function") || parent.is("function_expression")) && parent.parent()?.is("variable_declarator")
          ? parent.parent()?.field("name") : undefined;
      if (!fn) continue;
      labels.push(fn.text());
      if (!inCase) owner ??= fn.text();
    }
  }
  return { owner, caller: labels.reverse().join(" / ") || "collection", repeats };
}
