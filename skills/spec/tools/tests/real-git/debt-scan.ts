import { Lang, parse, type SgNode } from "@ast-grep/napi";
import { closure, indexSources } from "./debt-scan-imports";
import { argument, bindingsOf, callee, context, literal, resolve, tokens } from "./debt-scan-syntax";

export interface Finding {
  key: string;
  rule: string;
  path: string;
  line: number;
  caller: string;
  operation: string;
  blocking: boolean;
  tests: string[];
}

type Index = ReturnType<typeof indexSources>;

export function scanDebt(root: string, paths?: string[]): Finding[] {
  const index = indexSources(root);
  return scan(index, paths ?? [...index.targets]);
}

export function scanAffected(root: string, changed: string[], previous: string[] = []) {
  const index = indexSources(root);
  // Adding or removing a production import can reclassify an unchanged helper.
  // Include its old keys as well as the tests which consume its new state.
  const inspect = new Set([...changed, ...index.support, ...previous.filter(path => !index.targets.has(path))]);
  const paths = closure([...inspect], index.reverse).filter(path => index.targets.has(path) || inspect.has(path));
  return { paths, findings: scan(index, paths) };
}

const costs = new Map([
  ["repoWithOrigin", "repo"], ["joinedRepo", "repo"],
  ["inspectCandidate", "inspection"], ["copyCandidateFiles", "copy"],
  ["checkInstalledRestart", "restart"], ["numberedApproval", "launch"], ["inspectNumberedPair", "launch"],
]);

function duration(node: SgNode | undefined) {
  return node?.is("number") ? Number(node.text().replaceAll("_", "")) : NaN;
}

function compact(text: string) {
  return text.length < 105 ? text : text.slice(0, 72) + "…" + Bun.SHA256.hash(text, "hex").slice(0, 24);
}

function scan(index: Index, paths: string[]) {
  const requested = new Set(paths);
  const findings: Finding[] = [];
  const helpers = new Set<string>();
  const callers = new Map<string, (() => void)[]>();
  for (const path of closure(paths, index.forward)) {
    if (!index.targets.has(path)) continue;
    const source = index.files.get(path)!;
    const lang = path.endsWith(".tsx") ? Lang.Tsx : /\.([cm]?js|jsx)$/.test(path) ? Lang.JavaScript : Lang.TypeScript;
    const root = parse(lang, source.text).root();
    // Traverse each syntax tree once for the common queries. Resolve all declarations
    // before looking at calls, including forward references and imported aliases.
    const nodes = Map.groupBy(root.findAll({ rule: { any: [
      { kind: "import_statement" }, { kind: "variable_declarator" }, { kind: "ERROR" }, { kind: "call_expression" },
    ] } }), node => node.kind());
    const bindings = bindingsOf(nodes.get("import_statement") ?? [], nodes.get("variable_declarator") ?? [], source);
    let tests: string[] | undefined;

    function emit(node: SgNode, rule: string, shape: string, blocking = true) {
      const { owner, caller: scope, repeats } = context(node, bindings);
      if (owner && blocking && !["syntax", "disabled"].includes(rule)) helpers.add(path + ":" + owner);
      if (!requested.has(path)) return;
      const operation = compact([shape, ...repeats].join(" in "));
      const caller = compact(scope);
      const key = JSON.stringify([rule, path, caller, operation]);
      tests ??= closure([path], index.reverse).filter(p => index.tests.has(p));
      findings.push({ key, path, rule, caller, operation, blocking, tests, line: node.range().start.line + 1 });
    }

    for (const gap of nodes.get("ERROR") ?? []) emit(gap, "syntax", "unparsed: " + tokens(gap));
    if (source.invalid) emit(root, "syntax", "import scan failed");
    if (source.text.includes("emptyReadDelay")) {
      for (const pair of root.findAll({ rule: { any: [{ kind: "assignment_expression" }, { kind: "pair" }] } })) {
        const key = pair.field("left") ?? pair.field("key");
        const value = pair.field("right") ?? pair.field("value");
        if ((callee(key).endsWith(".emptyReadDelay") || key?.text() === "emptyReadDelay") && duration(value ?? undefined) > 0) {
          emit(pair, "wait", tokens(pair));
        }
      }
    }
    if (source.text.includes("--trial-crew")) {
      for (const arg of root.findAll({ rule: { kind: "string" } })) {
        if (arg.parent()?.is("array") && literal(arg) === "--trial-crew") emit(arg, "legacy", "--trial-crew", false);
      }
    }
    for (const call of nodes.get("call_expression") ?? []) {
      const fn = call.field("function");
      if (!fn || fn.is("call_expression")) continue;
      const ref = resolve(callee(fn), bindings, call);
      const name = ref.name;
      const args = () => call.field("arguments")?.namedChildren().filter(n => !n.is("comment")) ?? [];
      const shape = () => name + "(" + args().map(arg => argument(arg, bindings)).join(",") + ")";
      const cost = costs.get(name.split(".").at(-1)!) ?? (/\.(clone|addWorktree)$/.test(name) ? "repo" : undefined);
      if (cost) emit(call, cost, shape());
      else if (name === "copyTestPackage") emit(call, "partial-copy", shape(), false);
      else if (/^(Bun\.)?(spawn|spawnSync|execFile|execFileSync|fork)$/.test(name)
        || /^child_process\.(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)$/.test(name)) {
        // Timeouts and stdio plumbing are not additional process launches.
        emit(call, "process", name + "(" + argument(args()[0], bindings) + ")");
      } else if (/^(Bun\.)?(sleep|sleepSync|setTimeout)$/.test(name)) {
        const delay = args()[name === "setTimeout" ? 1 : 0];
        const ms = duration(delay);
        if (ms !== 0) emit(call, "wait", shape(), ms >= 100 && !/process\s*\.\s*exit\(/.test(args()[0]?.text() ?? ""));
      } else if (/^(test|describe|it)\.(only|skip|todo)$/.test(name)) emit(call, "disabled", shape());
      else if (/^(test|describe|it)\.each$/.test(name)) emit(call, "table", shape(), false);
      else if (/^(workerPassFixture|deliveryArchiveFixture|ownedCases)$/.test(name)) emit(call, "worker", shape(), false);
      else if (name === "realpathSync" && call.ancestors().some(p => p.is("call_expression") && callee(p.field("function")).endsWith(".map"))) emit(call, "resolve", shape(), false);
      else if (name === "runManagedRequest" && args().some(a => literal(a) === "staged")) emit(call, "legacy", shape(), false);
      else if (/^(Bun|test|it|describe)\.\?$/.test(name)) emit(call, "ambiguous", tokens(fn), false);
      else if (name && !name.includes(".")) {
        const symbol = (ref.file ?? path) + ":" + name;
        if (!callers.has(symbol)) callers.set(symbol, []);
        callers.get(symbol)!.push(() => emit(call, "helper", shape()));
      }
    }
  }
  // Each static call is charged once, even when more than one expensive
  // operation makes a helper costly, or helpers call one another recursively.
  for (const symbol of helpers) for (const charge of callers.get(symbol) ?? []) charge();
  return findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}
