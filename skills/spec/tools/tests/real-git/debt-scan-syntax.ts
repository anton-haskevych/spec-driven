import type { SgNode } from "@ast-grep/napi";
import type { Source } from "./debt-scan-imports";

interface Binding { name: string; file?: string }
type Bindings = Map<string, Binding>;

export function literal(node: SgNode | null | undefined) {
  if (node?.is("string") || (node?.is("template_string") && !node.text().includes("${"))) return node.text().slice(1, -1);
}

export function callee(node: SgNode | null): string {
  if (!node) return "";
  if (node.is("identifier")) return node.text();
  if (node.is("parenthesized_expression")) return callee(node.namedChildren()[0] ?? null);
  if (node.is("call_expression")) return callee(node.field("function"));
  if (node.is("member_expression") || node.is("subscript_expression")) {
    const member = node.field("property")?.text() ?? literal(node.field("index")) ?? "?";
    return callee(node.field("object")) + "." + member;
  }
  return "";
}

export function resolve(name: string, bindings: Bindings): Binding {
  const [first, ...rest] = name.split(".");
  const binding = bindings.get(first!);
  if (!binding) return { name };
  const prefix = binding.name === "*" ? [] : [binding.name];
  return { file: binding.file, name: [...prefix, ...rest].join(".") };
}

export function bindingsOf(root: SgNode, source: Source) {
  const bindings: Bindings = new Map();
  for (const statement of root.findAll({ rule: { kind: "import_statement" } })) {
    if (/^import\s+type\b/.test(statement.text())) continue;
    const specifier = literal(statement.field("source"));
    if (!specifier) continue;
    const file = source.imports.get(specifier);
    for (const item of statement.findAll({ rule: { kind: "import_specifier" } })) {
      if (/^type\s/.test(item.text())) continue;
      const name = item.field("name")!.text();
      bindings.set(item.field("alias")?.text() ?? name, { name, file });
    }
    const ns = statement.find({ rule: { kind: "namespace_import" } })?.namedChildren()[0];
    if (ns) bindings.set(ns.text(), { name: specifier === "bun" ? "Bun" : "*", file });
  }
  // Substitute only unambiguous constant aliases. Resolving a shadowed local across
  // sibling tests would make unrelated edits change a site's fingerprint.
  const aliases = new Map<string, Binding | undefined>();
  for (const decl of root.findAll({ rule: { kind: "variable_declarator" } })) {
    const value = decl.field("value");
    if (!value || !["identifier", "member_expression", "subscript_expression"].includes(String(value.kind()))) continue;
    const base = callee(value);
    if (!base) continue;
    const name = decl.field("name");
    if (name?.is("object_pattern")) {
      for (const item of name.namedChildren()) {
        const key = item.field("key") ?? item;
        const local = item.field("value") ?? key;
        bindings.set(local.text(), resolve(base + "." + key.text(), bindings));
      }
    } else if (name?.is("identifier")) {
      const ref = resolve(base, bindings);
      if (decl.parent()?.child(0)?.is("const")) {
        aliases.set(name.text(), aliases.has(name.text()) ? undefined : ref);
      }
    }
  }
  for (const [key, value] of aliases) if (value && !bindings.has(key)) bindings.set(key, value);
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
  return node?.is("identifier") ? resolve(node.text(), bindings).name : tokens(node);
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
      const name = resolve(callee(fn), bindings).name;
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
