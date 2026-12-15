import { expect, test } from "bun:test";
import { realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { trialCatalogSocket } from "./support/runtime/codex/crew-delivery";
import { createTree } from "./tree";

test("a worker trial cannot borrow another trial's catalog or accept a socket through a linked root", () => {
  const a = createTree("trial-a-");
  const b = createTree("trial-b-");
  const first = realpathSync.native(a.root);
  const second = realpathSync.native(b.root);
  const socket = join(first, "catalog.sock");
  const linked = join(second, "catalog.sock");
  const server = Bun.serve({ unix: socket, fetch: () => new Response() });
  try {
    expect(trialCatalogSocket(first)).toBeTrue();
    expect(trialCatalogSocket(second)).toBeFalse();
    symlinkSync(socket, linked);
    expect(trialCatalogSocket(second)).toBeFalse();
    unlinkSync(linked);
    symlinkSync(join("/private/tmp", "codex-daemon-" + process.getuid?.(),
      Bun.CryptoHasher.hash("sha256", socket, "hex")), linked);
    expect(trialCatalogSocket(second)).toBeFalse();
    const alias = join(second, "alias");
    symlinkSync(first, alias);
    expect(trialCatalogSocket(alias)).toBeFalse();
  } finally { server.stop(true); b.cleanup(); a.cleanup(); }
});
