import { posix } from "node:path";

// What the rules of this project read of a file.
export interface Node {
  type: string;
  parent: Node;
  value?: unknown;
  name?: string;
  callee?: Node;
  object?: Node;
  property?: Node;
  key?: Node;
  computed?: boolean;
  arguments?: Node[];
  elements?: (Node | null)[];
  specifiers?: Node[];
  imported?: Node;
  local?: Node;
  source?: Node | null;
  importKind?: string;
  exportKind?: string;
  init?: Node | null;
  body?: Node | Node[];
  argument?: Node | null;
  id?: Node | null;
  returnType?: Node | null;
  typeAnnotation?: Node | null;
  typeName?: Node;
}

interface Definition { node: Node }
interface Scope { set: Map<string, { defs: Definition[] }>; upper: Scope | null }

export interface Context {
  filename: string;
  sourceCode: { ast: Node; getScope(node: Node): Scope };
  report(finding: { node: Node; message: string }): void;
}

export const fileOf = ({ filename }: Context): string => filename.split("/skills/spec/tools/")[1] ?? "";

// Where this file says what a name is. Undefined: it is a global.
export function defined({ sourceCode }: Context, name: string, from: Node): Node | undefined {
  for (let scope: Scope | null = sourceCode.getScope(from); scope; scope = scope.upper) {
    const [definition] = scope.set.get(name)?.defs ?? [];
    if (definition) return definition.node;
  }
}

// The file behind a relative import, as the lists name it, without its ending.
export const moduleOf = (file: string, source: unknown): string =>
  typeof source === "string" && source.startsWith(".") ? posix.join(posix.dirname(file), source).replace(/\.ts$/, "") : "";

export function childrenOf(node: Node): Node[] {
  return Object.entries(node).flatMap(([key, child]) => key === "parent" ? [] : Array.isArray(child) ? child : [child])
    .filter((child): child is Node => typeof child?.type === "string");
}

export const isFunction = ({ type }: Node): boolean => /^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(type);
