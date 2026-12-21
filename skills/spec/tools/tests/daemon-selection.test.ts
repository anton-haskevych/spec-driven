import { expect, test } from "bun:test";
import { realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { selection } from "../runtime/codex/daemon-selection";
import { probeCodex, type ProbeRequest } from "../runtime/codex/probe";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeThread } from "./codex-fixture";
import { createTree } from "./tree";

test("publication skips only a stable selection and always observes the caller again", async () => {
  const tree = createTree("select-");
  const home = realpathSync(tree.root);
  const target = join(home, "server");
  const socketPath = join(home, "app-server-control/app-server-control.sock");
  tree.write("app-server-control/lock", "");
  symlinkSync(target, socketPath);
  const serve = (unix: string) => Bun.serve({ unix, fetch: () => new Response() });
  let server = serve(target);
  const custom = serve(join(home, "custom"));
  let cli = "first", selected = socketPath, discoveries = 0, reads = 0, opens = 0;
  let present = true, replaced = false, stale = false;
  const assets = { root: home, revision: "one", version: "test", revalidate: () => true };
  const request: ProbeRequest = { source: LOCAL_CODEX, mode: "local-daemon", threadId: "author", cwd: home, callerOnly: true };
  const observe = async (publication = true) => probeCodex({ ...request, ...(publication && { publication: assets }) }, {
    observedAt: "now",
    select: () => selection(assets, home, () => cli || undefined, () => true),
    runner: { async run() {
      discoveries++;
      const evidence = { status: "running", cliVersion: "0.179.0", appServerVersion: "0.178.0", socketPath: selected };
      return { code: 0, stdout: JSON.stringify(evidence), stderr: "" };
    } },
    connect: async ({ url }) => {
      opens++;
      if (stale) {
        stale = false;
        return { ok: false, reason: "socket unavailable", stage: "socket open" };
      }
      expect(url).toBe("ws+unix://" + selected);
      return { ok: true, value: {
        close() {},
        async request() {
          reads++;
          if (replaced) unlinkSync(socketPath);
          return { ok: true, value: nativeThread(present ? "author" : "other", home) };
        },
      } };
    },
  });
  try {
    expect((await observe()).discovery.state).toBe("observed");
    expect((await observe()).discovery.state).toBe("observed");
    expect([discoveries, opens, reads]).toEqual([1, 2, 2]);
    present = false;
    expect((await observe()).discovery.state).toBe("unavailable");
    expect([discoveries, opens, reads]).toEqual([1, 3, 3]);
    present = true;
    for (const change of [
      () => { cli = "second"; },
      () => { assets.revision = "two"; },
      () => { unlinkSync(socketPath); symlinkSync(target, socketPath); },
      () => { server.stop(true); server = serve(target); },
    ]) {
      const before = discoveries;
      change();
      expect((await observe()).discovery.state).toBe("observed");
      expect(discoveries).toBe(before + 1);
    }
    await observe(false);
    expect(discoveries).toBe(6);
    stale = true;
    expect((await observe()).discovery.state).toBe("observed");
    expect(discoveries).toBe(7);
    replaced = true;
    expect((await observe()).discovery.state).toBe("unavailable");
    replaced = false;
    symlinkSync(target, socketPath);
    cli = "";
    await observe();
    selected = join(home, "custom");
    expect((await observe()).discovery.state).toBe("observed");
    expect(discoveries).toBe(9);
  } finally {
    server.stop(true);
    custom.stop(true);
    tree.cleanup();
  }
});
