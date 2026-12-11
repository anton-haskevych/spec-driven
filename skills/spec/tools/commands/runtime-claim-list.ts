import { readStoredRuntimeClaims, type StoredRuntimeClaimDeps } from "../claims/read-stored-runtime";
import type { RemoteClaimJoin } from "../claims/remote-joins";
import { remoteHolderName } from "../claims/remote-payload";
import { sessionLabel } from "../sessions/label";

export type RuntimeClaimListDeps = StoredRuntimeClaimDeps;

export function createStoredRuntimeClaimListCommand(deps: RuntimeClaimListDeps) {
  return {
    async run(projectDir: string, args: readonly string[]): Promise<string> {
      if (args.length !== 1 || args[0] !== "list") {
        return "claim: qualified local reader supports only claim list; shared mutations are unavailable";
      }
      const result = await readStoredRuntimeClaims(projectDir, deps);
      return result.ok ? renderClaimList(result.value) : `claim: ${result.reason}`;
    },
  };
}

function renderClaimList(rows: RemoteClaimJoin): string {
  const lines = [...rows.local, ...rows.remote].map((row) => {
    const claim = row.document.claim;
    const name = row.status === "remote" ? remoteHolderName({ holder: row.holder, claim }) : sessionLabel(claim.sessionName, claim.ref.id);
    return `${claim.spec}#${claim.phase}  ${row.status}  ${name}  ${claim.workspace}`;
  });
  return lines.length > 0 ? lines.join("\n") : "claim: no claims";
}
