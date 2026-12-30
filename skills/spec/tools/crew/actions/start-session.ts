import type { Receipt, StartIdentity, StartRequest, WorkerHost } from "../../runtime/worker-host";
import { fateOfLostStart, type StartFate } from "../rules/start-fate";

// The one way a crew starts a session, a worker or its next overseer. `save` keeps who it is before anything is sent.

type SaveAndIssue = (start: StartIdentity, issue: () => void) => string | undefined;

export async function startSession(host: Pick<WorkerHost, "start">, request: StartRequest, save: SaveAndIssue, receipt?: Receipt): Promise<StartFate> {
  let issued = false;
  try {
    const outcome = await host.start(request, async (start, issue) => save(start, () => {
      issued = true;
      issue();
    }), receipt);
    switch (outcome.kind) {
      case "started": return { kind: "confirmed", start: outcome.worker };
      case "not-started": return { kind: issued ? "denied" : "never", reason: outcome.reason };
      case "uncertain": return { kind: "unknown", reason: outcome.reason };
    }
  } catch (cause) {
    return { kind: issued ? "unknown" : "never", reason: "host start failed: " + String(cause) };
  }
}

// After its answer got lost.
export async function settleStart(host: Pick<WorkerHost, "find">, start: StartIdentity, isSenderGone: boolean, now: () => number): Promise<StartFate> {
  try {
    const found = await host.find(start, isSenderGone);
    return fateOfLostStart(found, start.sentAt === undefined ? undefined : Date.parse(start.sentAt), now());
  } catch (cause) {
    return { kind: "unknown", reason: "host lookup failed: " + String(cause) };
  }
}
