// Who has which phase: what origin confirmed, what it hasn't heard yet, and both together.
export const claimTables = {
  // `body` is the text of the claim's commit. A row from before it was kept has none, and the next round reads it again.
  // Without an origin `remote_sha` is empty, and the row is all there is.
  claims: {
    comesBackFrom: "the remote",
    columns: `project TEXT, spec TEXT, phase TEXT, session TEXT NOT NULL, person TEXT NOT NULL, machine TEXT NOT NULL, cwd TEXT NOT NULL,
      branch TEXT, taken_at TEXT NOT NULL, remote_sha TEXT NOT NULL, body TEXT, PRIMARY KEY (project, spec, phase)`,
  },
  // Claims whose push got no answer yet, saved by claims/claim-attempts.ts. `sender` is the process that tried.
  claim_attempts: {
    comesBackFrom: "the damaged file",
    columns: `project TEXT, spec TEXT NOT NULL, phase TEXT NOT NULL, sha TEXT, session TEXT NOT NULL, body TEXT NOT NULL, wanted INTEGER NOT NULL,
      sender TEXT NOT NULL, made_at INTEGER NOT NULL, PRIMARY KEY (project, sha)`,
  },
  // Claims taken here that origin doesn't have yet, saved by claims/unsent-claims.ts and sent by sync/send-claims.ts. Older versions
  // don't know them, and nothing about them stands in another table until origin decided. `replaces` lists whose claim it may take
  // the place of on origin, as JSON. `pushed_at` is the last push without an answer. `given_back` is the closing it gets once it is there.
  unsent_claims: {
    comesBackFrom: "the damaged file",
    columns: `project TEXT, spec TEXT, phase TEXT, id TEXT NOT NULL, session TEXT NOT NULL, person TEXT NOT NULL, machine TEXT NOT NULL, cwd TEXT NOT NULL,
      branch TEXT, taken_at TEXT NOT NULL, body TEXT NOT NULL, replaces TEXT NOT NULL, pushed_at INTEGER, given_back TEXT, PRIMARY KEY (project, spec, phase)`,
  },
} as const;

const SHARED = "project, spec, phase, session, person, machine, cwd, branch, taken_at, body";

// For whoever asks who has a phase. Only what mirrors origin reads `claims`.
export const CLAIMS_NOW = [
  "DROP VIEW IF EXISTS claims_now",
  `CREATE VIEW claims_now AS SELECT ${SHARED}, '' AS remote_sha, 1 AS unsent FROM unsent_claims
    UNION ALL SELECT ${SHARED}, remote_sha, 0 FROM claims
    WHERE NOT EXISTS (SELECT 1 FROM unsent_claims AS mine WHERE mine.project = claims.project AND mine.spec = claims.spec AND mine.phase = claims.phase)`,
];
