import { dirname } from "node:path";
import { readIfPresent } from "../../claims/atomic-file";
import { stateDirIn } from "../../core/git";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { LaunchEvidence } from "../../launch/interactive";
import { launchTitle } from "../../launch/title";
import { writerFloorRefusal } from "../writer-protection";
import { interactivePort } from "./interactive-port";
import { openCodexTerminal } from "./interactive-terminal";
import { reviewInput, uncertain } from "./pickup-native";
import { advanceLaunch, pendingPickup, type Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import { independentSuccessor } from "./review-assignment";

type Check = (reviewer: Pickup) => Promise<Result<true>>;

export interface ReviewLaunch {
  endpoint: string;
  pin: string;
  publishedPlan?: string;
  expected?: Pickup;
  current(): boolean;
  confirmed(p: Pickup): Promise<boolean>;
  send(rpc: ProbeRpc, file: string, pickup: Pickup, check: Check): Promise<Result<Pickup>>;
}

export function reviewSender(endpoint: string, installation: LaunchEvidence["installation"], current: () => boolean): ReviewLaunch["send"] {
  return async (rpc, file, pickup, check) => {
    const { cwd, spec, outgoing, reviewRoute } = pickup;
    const failed = uncertain("review delivery unconfirmed");
    if (!reviewRoute || pickup.mode !== "review" || pickup.successor || installation.root !== pickup.root
      || installation.revision !== pickup.revision) return failed;
    let held: Pickup = pickup;
    let active = true;
    const valid = () => active && !writerFloorRefusal(stateDirIn(dirname(file))) && readIfPresent(file) === JSON.stringify(held);
    const advance = (next: Pickup) => {
      if (!active || !advanceLaunch(file, held, next)) return false;
      held = next;
      return true;
    };
    const port = interactivePort({
      own: { source: LOCAL_CODEX, id: outgoing }, endpoint,
      acceptRoot: (id, loaded) => independentSuccessor(id, outgoing, [...loaded, ...pickup.idleChildren ?? []]),
      async bindRoot({ id: successor }) {
        if (!current() || !valid() || !advance({ ...held, successor, reviewTurn: null })) return false;
        return (await check(held)).ok && valid() && advance({ ...held, reviewTurn: undefined });
      },
      acknowledged: reviewAck => advance({ ...held, reviewAck }),
      contradictoryReply() { advance({ ...held, reviewAck: null }); },
    }, rpc, valid);
    if (!port.ok) return failed;
    const sent = await openCodexTerminal(port.value, reviewRoute, {
      kind: "thread-plan", start: { cwd }, name: launchTitle(spec, "review"),
      target: { mode: "review", cwd, spec, installation }, input: reviewInput(pickup),
    }, () => valid() ? { ok: true, value: true } : failed, () => !!held.successor);
    const confirmed = sent.ok && current() && valid();
    active = false;
    const saved = pendingPickup(file);
    return confirmed && saved?.reviewAck ? { ok: true, value: saved } : failed;
  };
}
