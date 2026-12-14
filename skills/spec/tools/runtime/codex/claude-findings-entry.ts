import { lstatSync, mkdirSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { resolveIdentity } from "../resolve-identity";
import { inspectCandidate, type CandidateAssets } from "./candidate";

type Action = "orient" | "confirm";
const directory = (attempt: string) => "/tmp/spec-findings-" + attempt;

// The controller keeps the publication closure and both native readers alive.
// The installed process can select a step, never supply a transcript or a decision.
export function findingsEntry(cwd: string, { root, revision, version }: CandidateAssets) {
  const attempt = crypto.randomUUID();
  const script = join(root, "skills/spec/tools/runtime/codex/claude-findings-entry.ts");
  if (![process.execPath, script].every(path => /^\/[\w./@+-]+$/.test(path))) throw Error("Unsafe findings command");
  const command = (action: Action) => [process.execPath, script, attempt, action].join(" ");
  function listen(run: (action: Action, thread: string) => Promise<object | undefined>) {
    const dir = directory(attempt);
    const unix = join(dir, "rpc");
    mkdirSync(dir, { mode: 0o700 });
    function cleanup() {
      if (lstatSync(unix, { throwIfNoEntry: false })?.isSocket()) unlinkSync(unix);
      rmdirSync(dir);
    }
    let busy = false;
    try {
      const server = Bun.serve({ unix, maxRequestBodySize: 8192,
        async fetch(req, server) {
          server.timeout(req, 30);
          const denied = () => new Response(null, { status: 403 });
          if (busy || req.method !== "POST") return denied();
          busy = true;
          try {
            const data: unknown = await req.json();
            if (!isRecord(data) || typeof data.thread !== "string") return denied();
            const { action, thread } = data;
            if ((action !== "orient" && action !== "confirm")
              || !isDeepStrictEqual(data, { action, thread, cwd, assets: { root, revision, version } })) return denied();
            const value = await run(action, thread);
            return value ? Response.json(value) : denied();
          } catch { return denied(); }
          finally { busy = false; }
        },
      });
      return async () => { await server.stop(true); cleanup(); };
    } catch (error) { cleanup(); throw error; }
  }
  return { attempt, command, listen };
}

async function receive() {
  const [, , attempt, action] = Bun.argv;
  if (Bun.argv.length !== 4 || !attempt || !/^[a-f0-9-]{36}$/.test(attempt)
    || (action !== "orient" && action !== "confirm") || process.env.CODEX_HOME) return;
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  if (!own.ok) return;
  const dir = directory(attempt);
  const info = lstatSync(dir);
  const unix = join(dir, "rpc");
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) || !lstatSync(unix).isSocket()) return;
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok) return;
  const body = { action, thread: own.value.id, cwd: realpathSync(process.cwd()), assets: assets.value };
  const response = await fetch("http://localhost/", {
    unix, method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000), body: JSON.stringify(body),
  });
  if (!response.ok) return;
  const value: unknown = await response.json();
  if (isRecord(value) && value.kind === (action === "orient" ? "orientation" : "start-approved")) return value;
}

if (import.meta.main) {
  const result = await receive().catch(() => undefined);
  if (result) console.log(JSON.stringify(result));
  else process.exitCode = 1;
}
