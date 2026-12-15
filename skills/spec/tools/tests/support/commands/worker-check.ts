import { join } from "node:path";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { isPhaseId } from "../../../context/request";
import { completedFooter } from "../../../crew/crew-line";

const moduleName = /^[\w-]+(?:\.test)?\.ts$/;

export function rootGuidance(file: string) {
  return file === "README.md" || file === "AGENTS.md" || file === "CLAUDE.md";
}

// The approved exercise contains flat TypeScript files and a documentation
// tree. Never send arbitrary project scripts, options or paths to the runner.
export function exerciseSources(cwd: string) {
  const docs = join(cwd, "docs");
  if (!lstatSync(docs).isDirectory() || readdirSync(docs, { recursive: true, withFileTypes: true })
    .some(d => !d.isDirectory() && (!d.isFile() || !d.name.endsWith(".md")))) return;
  const files: string[] = [];
  const digest = new Bun.CryptoHasher("sha256");
  const scan = new Bun.Transpiler({ loader: "ts" });
  for (const file of readdirSync(cwd).sort()) {
    if (file === ".git" || file === "docs") continue;
    const path = join(cwd, file);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) return;
    if (rootGuidance(file) || file === ".gitignore" || file === ".gitattributes") continue;
    if (!moduleName.test(file)) return;
    const text = readFileSync(path, "utf8");
    const imports = scan.scan(text).imports;
    if (imports.some(row => row.path !== "bun:test" && !/^\.\/[\w-]+(?:\.ts)?$/.test(row.path))) return;
    if (/\b(?:Bun|process|require|eval|Function|globalThis|constructor|Worker|spawn|detached|Deno|WebAssembly)\b|\bimport\s*\(|\\u/.test(text)) return;
    files.push(file);
    digest.update(JSON.stringify([file, text]));
  }
  if (files.some(file => file.endsWith(".test.ts"))) return digest.digest("hex");
}

export function workerCommit(args: readonly string[]) {
  const [, , , , source, test, count, next] = args;
  if (args.length !== 8 || !source || !/^[a-zA-Z][\w-]*\.ts$/.test(source) || test !== source.slice(0, -3) + ".test.ts"
    || !next || (next !== "nothing" && (!/^[a-zA-Z0-9.]+$/.test(next) || !isPhaseId(next)))) return;
  const successor = next === "nothing" ? next : "phase " + next;
  const footer = completedFooter("Crew: needs you 0 (in-flight.md) · say if wrong " + count
    + " · PR group ready no · next " + successor + " · servers stopped none");
  if (footer) return { paths: [source, test], footer };
}
