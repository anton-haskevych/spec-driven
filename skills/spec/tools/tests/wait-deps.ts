import type { CrewWaitDeps } from "../commands/crew/wait";
import type { PollClock } from "../pr/babysit/poll";
import type { Runner } from "../core/run";
import type { Agent } from "./crew-fake-deps";
import { CREW_NOW, fastCrewDeps } from "./crew-fake-deps";
import { env } from "./crew-tick-fast";
import { openHub } from "../hub/open";
import { serializeDoc } from "../record/document";
import { NO_ORIGIN, upkeepOn, type OpenUpkeep } from "../sync/keep-current";
import { fakeOrigin, originPorts } from "./fake-origin";
import { hubFolder, valueOf } from "./hub-fixture";
import { fakeClock } from "./fake-clock";

// What `crew wait` reads: this test's own Git answers, and the listed jobs as Claude's files would show them.
export function waitDeps(root: string, { runner, clock = fakeClock(), jobs = [], upkeep = () => ({ ok: false, reason: NO_ORIGIN }) }: { runner: Runner; clock?: PollClock; jobs?: Agent[]; upkeep?: OpenUpkeep }): CrewWaitDeps {
  return { ...fastCrewDeps(root, { env, agents: () => ({ ok: true, value: jobs }) }), runner, asyncRunner: { run: async (...args) => runner.run(...args) }, clock, upkeep };
}

// An origin and a hub for waits. Its time starts right after the last tick and moves with the wait's clock.
export function sharedOrigin(lastTick = () => CREW_NOW.getTime()) {
  const home = hubFolder();
  const origin = fakeOrigin();
  const later: { at: number; happen(): void }[] = [];
  const calls = { remote: 0 };
  return {
    origin, calls, home,
    // Happens on the remote once the wait's clock is there.
    after(ms: number, happen: () => void) { later.push({ at: ms, happen }); },
    write(docs: Record<string, unknown>, subject = "change") {
      return origin.write("taras", subject, Object.fromEntries(Object.entries(docs).map(([path, doc]) => [path, serializeDoc(doc)])));
    },
    upkeep: (clock: PollClock): OpenUpkeep => {
      const now = () => lastTick() + 1 + clock.now();
      const ports = originPorts(origin, now);
      return () => ({ ok: true, value: upkeepOn(valueOf(openHub(home.root)), "p", { ...ports, async remote(known) {
        calls.remote++;
        for (const due of later.splice(0)) due.at <= clock.now() ? due.happen() : later.push(due);
        return ports.remote(known);
      } }) });
    },
    [Symbol.dispose]: () => home[Symbol.dispose](),
  };
}
