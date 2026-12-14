import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { systemRunner } from "../core/run";
import { captureActiveClaude } from "../runtime/claude/active-capture";
import { digest } from "../runtime/claude/interactive-witness";
import { readProofFile } from "../runtime/codex/launch-witness";
import { launchScope, nativeHome, sdkReceipt } from "./installed-claude-launch-scope";
import { proofCatalogs } from "./installed-file-proof-catalogs";

async function witness() {
  const env = process.env;
  const setup = [env.PROOF_CODEX_HOME, env.PROOF_SOCKET, env.PROOF_CLAUDE_HOME, env.PROOF_REVISION, env.PROOF_ROOT];
  if (env.CODEX_THREAD_ID || env.PROOF_SOURCE !== "sdk" || !setup.every((s): s is string => !!s)
    || await Bun.stdin.text() !== "execute alpha 1\n") return;
  const scope = launchScope(setup);
  if (!scope || scope.adapter.cwd !== process.cwd() || scope.adapter.pluginRoot !== join(import.meta.dir, "../../../..")) return;
  const bound = await proofCatalogs(setup, "launch-claude");
  if (!bound) return;
  try {
    const signal = AbortSignal.timeout(12_000);
    const active = await captureActiveClaude(signal, { claudeHome: nativeHome(), runner: systemRunner,
      marketplace: bound.catalogs.claude, entry() {
        nativeHome();
        return { cwd: process.cwd(), main: Bun.main, argv: Bun.argv, env };
      } });
    if (!active.ok || bound.key !== scope.key) return;
    const text = sdkReceipt(scope, active.value.receipt);
    const live = await active.value.refresh(signal);
    if (!text || !live.ok || !isDeepStrictEqual(live.value, active.value.receipt) || signal.aborted
      || text !== sdkReceipt(scope, live.value) || !isDeepStrictEqual(launchScope(setup), scope)
      || !createExclusive(scope.receipt, text, crypto.randomUUID())) return;
    const wait = AbortSignal.timeout(45_000);
    while (!wait.aborted) {
      if (readProofFile(scope.receipt) !== text) return;
      if (readProofFile(scope.receipt + ".checked") === digest(text)) return true;
      await Bun.sleep(200);
    }
  } finally { bound.close(); }
}

const ok = await witness().catch(() => false);
await Bun.write(Bun.stdout, JSON.stringify({ ok: !!ok, kind: ok ? "receipt-only" : "pending", execution: false }) + "\n");
process.exit(ok ? 0 : 1);
