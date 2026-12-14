import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { managedPack } from "../../context/managed-pack";
import { stateDirIn } from "../../core/git";
import { defaultBranch, systemAsyncRunner } from "../../core/run";
import { pendingInteractiveLaunches } from "../../launch/managed-terminal-state";
import { currentNumberedDelivery } from "../../launch/numbered-delivery";
import { launchTitle } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { ownerOf } from "../../workspaces/owner";
import { readProofFile } from "../codex/launch-witness";
import { localDaemon } from "../codex/probe";
import { currentCheckout } from "../codex/terminal-proof";
import { socketInstance, writerInstance } from "../codex/writer-instance";
import { sameSession, sameSource } from "../identity";
import { digest, firstClaudeRequest, inviteFile } from "./interactive-witness";
import { bindClaudeRead } from "./paired-context";

const unavailable = { ok: false, status: "pending",
  reason: "Cannot verify Claude orientation. Preserve the reservation and stop. Do not relaunch, claim or edit." } as const;

export async function numberedOrientation(request: string) {
  try {
    const cwd = realpathSync(process.cwd());
    const bound = await bindClaudeRead(cwd);
    if (!bound.ok || process.env.CODEX_HOME) return unavailable;
    const { own, holder, runner, git, receipt, installations } = bound;
    const { common, pid, procStart, assetsAtEntry } = receipt;
    if (!sameSource(own.source, CLAUDE_CODE_SOURCE)) return unavailable;
    const saved = pendingInteractiveLaunches(stateDirIn(common));
    if (!saved.ok) return unavailable;
    const delivered = saved.value.find(row => row.id === own.id && row.observed && sameSession(row.observed.ref, own));
    if (!delivered?.observed || delivered.target.mode !== "execute") return unavailable;
    const { observed, ...attempt } = delivered;
    const { spec, phase, branch, commit: head, installation } = attempt.target;
    const { root, revision, version } = installation;
    if (request.replace(/\n$/, "") !== "execute " + spec + " " + phase || attempt.target.cwd !== cwd
      || !isDeepStrictEqual(assetsAtEntry, { root, revision, version })) return unavailable;
    const daemon = await localDaemon(systemAsyncRunner);
    const origin = claimOriginKey(git);
    const main = defaultBranch(cwd, runner);
    if (!daemon.ok || !origin.ok || !origin.value || !main) return unavailable;
    const endpoint = daemon.value.socketPath;
    const identity = [socketInstance(endpoint), writerInstance(stateDirIn(common, "writer-floor.json"))];
    const scope = { common, endpoint, identity, originKey: origin.value, holder };
    const invitation = readProofFile(inviteFile(common, own.id));
    const signal = AbortSignal.timeout(20_000);
    const first = await firstClaudeRequest(attempt, signal);
    if (!invitation || !first || first.firstTurn !== observed.firstTurn) return unavailable;
    const witness = digest([invitation, first, { pid, procStart }]);
    const current = () => !signal.aborted && isDeepStrictEqual(claimOriginKey(git), origin)
      && currentNumberedDelivery(scope, installations, delivered, witness);
    const active = async () => current() && await bound.current(bound.initial)
      && isDeepStrictEqual(await firstClaudeRequest(attempt, signal), first) && current();
    if (!await active()) return unavailable;
    const result = await managedPack(cwd, {
      mode: "resume", fresh: true, spec, phase, branch, head, defaultBranch: main, docs: loadSettings(cwd).docs,
    }, {
      own, holder, runner, now: () => new Date().toISOString(),
      verifyWriter: verify => current() ? bound.verify(verify) : unavailable,
      async read() {
        const inputs = await bound.read();
        if (!inputs.ok || !bound.matches(inputs.value) || !await bound.current(inputs.value.snapshot)) return unavailable;
        const { snapshot, worktreePaths } = inputs.value;
        const occupants = snapshot.sessions.filter(row => ownerOf(row.cwd, worktreePaths) === cwd);
        const [actor] = occupants;
        if (occupants.length !== 1 || !actor || !sameSession(actor.ref, own) || actor.attention
          || actor.name !== launchTitle(spec, "execute", phase) || !current()) return unavailable;
        return inputs;
      },
    });
    if (!result.ok || result.value.kind !== "orientation" || !result.value.fresh || result.value.syncRequired
      || !await active() || !currentCheckout(cwd, attempt.target, runner)) return unavailable;
    return { ok: true, value: { kind: "orientation", spec, phase, pack: result.value.pack } } as const;
  } catch { return unavailable; }
}
