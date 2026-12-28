import { gitCommonDir, type Git } from "../core/git";
import { processGone, processHolder } from "../core/pid-file";
import { bookkeeping } from "../hub/change";
import type { Lease } from "../hub/lease";
import { inHub } from "../hub/open";
import { projectOf } from "../hub/project-id";
import { requireValue } from "./save-scope";

const TURN_MS = 30 * 60_000;
const POLL_MS = 50;

export interface DestinationTurn {
  lease: Lease;
  check(): void;
  release(): void;
}

function* destination(git: Git, branch: string): Generator<number, DestinationTurn> {
  const origin = git.out(["remote", "get-url", "origin"]);
  const project = projectOf(origin.ok ? origin.value : undefined, requireValue(gitCommonDir(git)));
  const name = JSON.stringify(["publish", project.id, "refs/heads/" + branch]);
  const sender = processHolder(process.pid);
  for (;;) {
    const lease = requireValue(inHub(hub => bookkeeping.takeLease(hub, name, sender, Date.now(), TURN_MS, processGone)));
    if (lease) return {
      lease,
      check() {
        if (!origin.ok || requireValue(git.out(["remote", "get-url", "--push", "--all", "origin"])) !== origin.value)
          throw Error("publication destination changed");
        if (!requireValue(inHub(hub => bookkeeping.renewLease(hub, lease, Date.now(), TURN_MS))))
          throw Error("publication ownership changed. Preserve the original save.");
      },
      release() { inHub(hub => bookkeeping.giveBackLease(hub, lease)); },
    };
    yield POLL_MS;
  }
}

export function waitForDestination(git: Git, branch: string) {
  const waiting = destination(git, branch);
  let step = waiting.next();
  while (!step.done) {
    Bun.sleepSync(step.value);
    step = waiting.next();
  }
  return step.value;
}

export async function awaitDestination(git: Git, branch: string) {
  const waiting = destination(git, branch);
  let step = waiting.next();
  while (!step.done) {
    await Bun.sleep(step.value);
    step = waiting.next();
  }
  return step.value;
}
