import { expect } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import type { OwnershipEntryRequest, runOwnershipEntry } from "../runtime/codex/ownership-entry";
import type { WorkspaceEntryRequest, runWorkspaceEntry } from "../runtime/codex/workspace-entry";
import { liveSession } from "./factories";
import type { WorkingCopy } from "./git-repo";
import { checkWorkspacePair } from "./workspace-entry-fixture";

type Pair = Pick<OwnershipEntryRequest, "cwd" | "codexRoot" | "revision"> & { bin: string; home: string };
type Response = Awaited<ReturnType<typeof runOwnershipEntry>>;

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function installed(pair: Pair) {
  const { home, bin, cwd, codexRoot, revision } = pair;
  const claudeRoot = join(home, "claude-candidate");
  cpSync(codexRoot, claudeRoot, { recursive: true });
  const sessions = join(home, ".claude", "sessions");
  mkdirSync(sessions, { recursive: true });
  const registry = join(sessions, process.pid + ".json");
  const procStart = "Thu Oct  1 22:53:33 2026";
  const session = liveSession({ sessionId: "namesake", cwd, pid: process.pid, procStart });
  writeFileSync(registry, JSON.stringify(session));
  writeFileSync(join(bin, "ps"), `#!/bin/sh\necho "${process.pid} ${procStart}"\n`, { mode: 0o755 });
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const invoke = async (request: OwnershipEntryRequest | WorkspaceEntryRequest) => {
    const { runtime } = request;
    const workspace = "path" in request.operation;
    const entry = join(runtime === "claude" ? claudeRoot : codexRoot, "skills/spec/tools/runtime/codex", workspace ? "workspace-entry.ts" : "ownership-entry.ts");
    const script = 'const m = await import(process.argv[1]); console.log(JSON.stringify(await (m.runOwnershipEntry ?? m.runWorkspaceEntry)(JSON.parse(process.argv[2]))));';
    const child = Bun.spawn([process.execPath, "-e", script, entry, JSON.stringify(request)], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 20_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
        CODEX_THREAD_ID: runtime === "codex" ? "namesake" : "",
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
    });
    const [body, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, errors).toBe(0);
    return JSON.parse(body);
  };
  const run = (runtime: "claude" | "codex", operation: OwnershipEntryRequest["operation"],
    overrides: Partial<Pick<OwnershipEntryRequest, "claudeRoot" | "codexRoot" | "revision">> = {}): Promise<Response> =>
    invoke({ cwd, claudeRoot, codexRoot, revision, runtime, operation, ...overrides });
  const workspace = (runtime: "claude" | "codex", operation: WorkspaceEntryRequest["operation"]): ReturnType<typeof runWorkspaceEntry> =>
    invoke({ cwd, claudeRoot, codexRoot, revision, runtime, operation });
  return { run, workspace, registry, claudeRoot };
}

async function duringLastListing(pair: Pair, file: string, body: string, attempt: () => Promise<Response>) {
  const git = Bun.which("git");
  if (!git) throw Error("missing fixture git");
  const shim = join(pair.bin, "git");
  const source = join(pair.home, "replacement");
  const first = join(pair.home, "board-discovery");
  writeFileSync(source, body);
  writeFileSync(shim, `#!/bin/sh
set -e
if [ "$1" != ls-remote ] || [ "$4" != 'refs/spec-claims/*' ]; then exec "${git}" "$@"; fi
"${git}" "$@"
if [ -f "${first}" ]; then cp "${source}" "${file}"; else touch "${first}"; fi
`, { mode: 0o755 });
  try {
    const result = await attempt();
    expect(readFileSync(file, "utf8")).toBe(body);
    return result;
  } finally {
    rmSync(shim);
    rmSync(first, { force: true });
  }
}

async function checkLateActivation(pair: Pair, { run, registry, claudeRoot }: ReturnType<typeof installed>) {
  const file = join(claudeRoot, "skills/spec/status.md");
  const bytes = readFileSync(file);
  const activate = { action: "activate", restarted: true } as const;
  const changed = await duringLastListing(pair, file, "changed", () => run("codex", activate));
  expect(changed).toMatchObject({ ok: false, reason: expect.stringContaining("packages") });
  writeFileSync(file, bytes);
  const session = readFileSync(registry);
  const lost = await duringLastListing(pair, registry, "{}", () => run("claude", activate));
  expect(lost.ok).toBeFalse();
  writeFileSync(registry, session);
}

async function checkLateRollback(pair: Pair, installedPair: ReturnType<typeof installed>, generation: string) {
  const { run, registry, claudeRoot } = installedPair;
  const floor = join(pair.cwd, ".git/spec-board/writer-floor.json");
  const original = readFileSync(floor, "utf8");
  const resume = readFileSync(registry, "utf8");
  rmSync(registry);
  const attempt = () => run("codex", { generation, action: "rollback" });
  const resumed = await duringLastListing(pair, registry, resume, attempt);
  expect(resumed).toMatchObject({ ok: false, reason: expect.stringContaining("drain project sessions") });
  expect(readFileSync(floor, "utf8")).toBe(original);
  rmSync(registry);
  const file = join(claudeRoot, "skills/spec/status.md");
  const bytes = readFileSync(file);
  const changed = await duringLastListing(pair, file, "changed", attempt);
  expect(changed).toMatchObject({ ok: false, reason: expect.stringContaining("packages") });
  expect(readFileSync(floor, "utf8")).toBe(original);
  expect((await attempt()).ok).toBeFalse();
  writeFileSync(file, bytes);
}

export async function checkWorkspaceEntry(pair: Pair & Pick<WorkingCopy, "git">) {
  const installedPair = installed(pair);
  const { run } = installedPair;
  const generation = unwrap(await run("codex", { action: "activate", restarted: true }));
  if (typeof generation !== "string") throw new Error("missing writer generation");
  await checkWorkspacePair(pair, installedPair, generation);
  expect(unwrap(await run("codex", { generation, action: "rollback" }))).toBeTrue();
}

export async function checkOwnershipPair(pair: Pair) {
  const installedPair = installed(pair);
  const { run, claudeRoot } = installedPair;
  const floor = join(pair.cwd, ".git/spec-board/writer-floor.json");
  const activate = { action: "activate", restarted: true } as const;
  expect((await run("codex", { ...activate, restarted: false })).ok).toBeFalse();
  expect((await run("codex", activate, { claudeRoot: pair.codexRoot })).ok).toBeFalse();
  expect((await run("claude", activate, { claudeRoot: pair.codexRoot, codexRoot: claudeRoot })).ok).toBeFalse();
  expect((await run("codex", activate, { revision: "stale" })).ok).toBeFalse();
  await checkLateActivation(pair, installedPair);
  expect(existsSync(floor)).toBeFalse();
  const generation = unwrap(await run("codex", activate));
  if (typeof generation !== "string") throw new Error("missing writer generation");
  const phase = { generation, spec: "checkout", phase: "2" };
  const take = { ...phase, action: "take" } as const;
  const rollback = { generation, action: "rollback" } as const;
  expect((await run("codex", { ...take, generation: crypto.randomUUID() })).ok).toBeFalse();
  expect(unwrap(await run("codex", take))).toBe("taken");
  expect((await run("claude", take)).ok).toBeFalse();
  const prior = unwrap(await run("claude", { ...phase, action: "preview", for: "takeover" }));
  if (typeof prior !== "object") throw new Error("missing takeover preview");
  expect(prior.local?.claim.ref.source.runtime).toBe("codex");
  expect(prior.local?.record.originClaimSha).toBe(prior.remote?.sha);
  const takeover = { ...phase, action: "takeover", expected: prior } as const;
  expect(unwrap(await run("claude", takeover))).toBe("taken");
  expect((await run("claude", takeover)).ok).toBeFalse();
  const release = { ...phase, action: "release", expected: prior } as const;
  expect(unwrap(await run("codex", release))).toBe("unheld");
  expect((await run("claude", release)).ok).toBeFalse();
  const expected = unwrap(await run("claude", { ...phase, action: "preview", for: "release" }));
  if (typeof expected !== "object") throw new Error("missing release preview");
  expect(expected.remote?.document.claim.ref.source.runtime).toBe("claude");
  expect(expected.remote?.document.claim.takenFrom).toEqual(prior.local?.claim.ref);
  expect(unwrap(await run("claude", { ...release, expected }))).toBe("released");
  expect((await run("codex", rollback)).ok).toBeFalse();
  await checkLateRollback(pair, installedPair, generation);
  expect(unwrap(await run("codex", rollback))).toBeTrue();
  expect(existsSync(floor)).toBeFalse();
}
