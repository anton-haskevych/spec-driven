import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { installerCatalogs } from "../runtime/codex/installed-cycle";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";

function fixture() {
  const calls: string[] = [];
  const trap = async (): Promise<never> => {
    calls.push("unexpected authority");
    throw Error("private transport details");
  };
  const catalogs: RestartCatalogs = { claude: { run: trap }, codex: { source: LOCAL_CODEX, request: trap } };
  return { calls, readers: { ...catalogs, sessions: trap, readProject: trap, authorize: trap, read: trap } };
}

test("isolated trial dependencies can supply only the two installation catalogs", () => {
  const { readers } = fixture();
  expect(installerCatalogs()).toBeUndefined();
  expect(installerCatalogs(readers)).toEqual({ claude: readers.claude, codex: readers.codex });
});

