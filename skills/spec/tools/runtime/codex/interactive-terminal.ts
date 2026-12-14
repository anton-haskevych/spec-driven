import type { Result } from "../../core/result";
import type { VerifyLease } from "../../workspaces/coordination";
import { sameSource } from "../identity";
import type { CodexSource } from "../sessions";
import type { planCodexLaunch } from "./launch";

type Launch = Extract<ReturnType<typeof planCodexLaunch>, { ok: true }>["value"];
type Plan = Omit<Launch, "target"> & { target: Launch["target"] | {
  mode: "prep" | "review"; spec: string; cwd: string; installation: Launch["target"]["installation"];
} };

interface OpenedTerminal {
  id: string;
  source: CodexSource;
  observedCwd: string;
  send(input: Plan["input"], verify: VerifyLease, signal: AbortSignal): Promise<Result<true>>;
}

export interface CodexInteractiveLauncher {
  source: CodexSource;
  cancel?: AbortSignal;
  launch(request: { id: string; start: Plan["start"]; name: string }, verify: VerifyLease, signal: AbortSignal): Promise<Result<OpenedTerminal>>;
}

export async function openCodexTerminal(
  host: CodexInteractiveLauncher, id: string, plan: Plan, verify: VerifyLease, checkCheckout: () => boolean,
): Promise<Result<true>> {
  const { target, start, name, input } = plan;
  const { source } = target.installation;
  const changed = { ok: false, reason: "cannot verify the interactive Codex terminal" } as const;
  const timeout = AbortSignal.timeout(15_000);
  const signal = host.cancel ? AbortSignal.any([host.cancel, timeout]) : timeout;
  const current = () => !signal.aborted && sameSource(host.source, source) ? verify() : changed;
  if (start.cwd !== target.cwd || !current().ok) return changed;

  // A launcher that never replies must not hold the repository lease indefinitely.
  const deadline = Promise.withResolvers<typeof changed>();
  const abort = () => deadline.resolve(changed);
  signal.addEventListener("abort", abort, { once: true });
  try {
    const opened = await Promise.race([host.launch({ id, start: { cwd: start.cwd }, name }, current, signal), deadline.promise]);
    if (!opened.ok) return opened;
    const window = opened.value;
    const bound = () => window.id === id && window.observedCwd === target.cwd && sameSource(window.source, source) ? current() : changed;
    if (!bound().ok || !checkCheckout() || !bound().ok) return changed;
    const sent = await Promise.race([window.send(input, bound, signal), deadline.promise]);
    return sent.ok && sent.value === true && bound().ok ? sent : changed;
  } catch {
    return changed;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
