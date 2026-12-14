import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { isPhaseId } from "../context/request";
import { completedFooter } from "../crew/crew-line";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimDeps, verifyClaim, type HandoffRequest } from "./managed-handoff";
import { keep } from "./release-check";
import type { WorkerStep } from "./worker-step";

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

function changed(step: WorkerStep, paths: readonly string[]) {
  const status = step.git.run(["status", "--porcelain=v1", "--untracked-files=all", "-z"]);
  if (status.code || status.stderr || !status.stdout.endsWith("\0")) return false;
  const rows = status.stdout.slice(0, -1).split("\0");
  return rows.every(r => /^(?: M|\?\?) /.test(r)) && isDeepStrictEqual(rows.map(r => r.slice(3)).sort(), [...paths].sort());
}

export async function checkWorkerFiles(step: WorkerStep, request: HandoffRequest, args: readonly string[]) {
  const { git, cwd, ownership } = step;
  const commit = args[1] === "commit" && workerCommit(args);
  if (!step.bounded || (commit ? !changed(step, commit.paths) : args[1] !== "test" || args.length !== 4)) return keep;
  const initial = exerciseSources(cwd);
  if (!initial) return { ok: false, reason: "Worker test held. Check the project files, flat TypeScript imports and source restrictions. Keep the claim." } as const;
  if (!await step.active() || !step.current()) return keep;
  const result = ownership.runner.run([process.execPath, "test"], { cwd, timeoutMs: 120000 });
  if (exerciseSources(cwd) !== initial || !step.current())
    return { ok: false, reason: "Worker test held. Sources or ownership changed during the test. Keep the claim." } as const;
  if (!commit && result.code === 1 && result.stderr.includes("(fail)"))
    return { ok: true, value: "Tests failed\n" + result.stderr.slice(-2000) } as const;
  if (result.code !== 0 || !/\b[1-9]\d* pass\b/.test(result.stderr))
    return { ok: false, reason: "Worker test held. Bun did not confirm a passing test run. Keep the claim." } as const;
  if (!commit) return { ok: true, value: "Tests passed\n" + result.stderr.slice(-1000) } as const;
  const { paths, footer } = commit;
  return withWorkspaceLease(cwd, ownership.runner, async verify => {
    const claims = claimDeps(ownership, verify, request);
    if (!(await verifyClaim({ git, dir: cwd, claims, request })).ok || !await step.active()
      || !claims.verifyLease().ok || !step.current() || !changed(step, paths) || exerciseSources(cwd) !== initial) return keep;
    const subject = "[handoff] " + request.spec + ": complete phase " + request.phase;
    if (!git.out(["add", "--", ...paths]).ok || !verify().ok || !step.current() || exerciseSources(cwd) !== initial
      || !git.out(["commit", "--only", "-m", subject, "-m", footer, "--", ...paths]).ok) return keep;
    const head = git.out(["rev-parse", "HEAD"]);
    if (!head.ok || head.value === step.head || !verify().ok || !step.current() || exerciseSources(cwd) !== initial) return keep;
    return { ok: true, value: "Committed " + head.value + "\n" + footer } as const;
  });
}
