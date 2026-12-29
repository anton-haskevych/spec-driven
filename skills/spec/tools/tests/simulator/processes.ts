// Processes that stop at every call to the outside world. The steps decide which one goes on, with what luck, and which one
// dies there. No timers and no real time, so the same steps always do the same.

// What happens at the next call. "good": it works and answers.
export type Luck = "good" | "answer lost" | "refused" | "dies";

export interface Process {
  id: string;
  // The session that runs it.
  by: string;
  // Waits for its turn. A process that died never gets one.
  outside(call: string): Promise<Luck>;
  readonly state: "waiting" | "finished" | "dead";
  readonly call: string;
}

interface Running extends Process {
  state: Process["state"];
  pending: { call: string; go(luck: Luck): void }[];
  // Settles when it waits again or finished.
  stopped: PromiseWithResolvers<void>;
}

export function processes() {
  const all: Running[] = [];

  async function start(by: string, work: (self: Process) => Promise<void>): Promise<Process> {
    const self: Running = {
      id: `p${all.length + 1}`, by, state: "waiting", pending: [], get call() { return this.pending[0]?.call ?? ""; }, stopped: Promise.withResolvers<void>(),
      outside(call) {
        const turn = Promise.withResolvers<Luck>();
        self.pending.push({ call, go: turn.resolve });
        self.stopped.resolve();
        return turn.promise;
      },
    };
    all.push(self);
    work(self).then(() => {
      if (self.state === "waiting") self.state = "finished";
      self.stopped.resolve();
    }, (error) => self.stopped.reject(error));
    await self.stopped.promise;
    return self;
  }

  async function advance(id: string, luck: Luck = "good", index = 0): Promise<void> {
    const self = all.find((each) => each.id === id);
    if (self?.state !== "waiting") return;
    self.stopped = Promise.withResolvers<void>();
    self.pending.splice(index, 1)[0]!.go(luck);
    if (!self.pending.length) await self.stopped.promise;
  }

  function kill(id: string): void {
    const self = all.find((each) => each.id === id);
    if (self?.state !== "waiting") return;
    self.state = "dead";
    self.stopped.resolve();
  }

  return {
    start, advance, kill,
    async except(id: string, held: string) {
      const self = all.find(each => each.id === id)!;
      while (self.state === "waiting") {
        const free = () => self.pending.findIndex(job => job.call !== held);
        if (free() < 0) await Bun.sleep(0);
        if (free() < 0) return;
        await advance(id, "good", free());
      }
    },
    waiting: () => all.filter(({ state }) => state === "waiting"),
    isGone: (id: string) => all.find((each) => each.id === id)?.state !== "waiting",
    async finish(id: string): Promise<void> {
      while (all.find((each) => each.id === id)?.state === "waiting") await advance(id);
    },
  };
}
export type Processes = ReturnType<typeof processes>;
