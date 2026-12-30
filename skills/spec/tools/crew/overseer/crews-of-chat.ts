import type { Result } from "../../core/result";
import { read, type Hub } from "../../hub/open";

// What a session has to do with the crews of this computer, for the hooks. They ask at every prompt of every project, so it
// is one look in the hub.

export interface ChatCrew {
  run: string;
  spec?: string;
  overseer: string;
  // The Claude folder of that overseer.
  home?: string;
  commonDir: string;
  // What its overseer's chat was called when it was started to go on with the crew.
  title?: string;
  // When this session last began to move it.
  triedAt?: number;
}

export interface ChatCrews {
  directs: ChatCrew[];
  // It ran these once, and somebody else directs them now. A session that has a phase meanwhile is about that phase.
  left: ChatCrew[];
}

interface Stored { run: string; spec: string | null; overseer: string; home: string | null; commonDir: string; title: string | null; triedAt: number | null; hasPhase: number }

export function crewsOfChat(hub: Hub, session: string): Result<ChatCrews> {
  return read(hub, (db) => {
    const rows = db.query<Stored, [string]>(`SELECT id AS run, spec, overseer, home, common_dir AS commonDir,
        (SELECT title FROM rotations WHERE rotations.run = runs.id AND stage = 'done' AND session = overseer) AS title,
        (SELECT max(made_at) FROM rotations WHERE rotations.run = runs.id AND by_overseer = ?1) AS triedAt,
        EXISTS (SELECT 1 FROM claims_now WHERE session = ?1) AS hasPhase
      FROM runs WHERE state <> 'finished' AND overseer IS NOT NULL AND id IN (SELECT run FROM run_overseers WHERE session = ?1) ORDER BY started_at`).all(session);
    const crew = ({ run, spec, overseer, home, commonDir, title, triedAt }: Stored): ChatCrew =>
      ({ run, overseer, commonDir, ...(spec !== null && { spec }), ...(home !== null && { home }), ...(title !== null && { title }), ...(triedAt !== null && { triedAt }) });
    return { directs: rows.filter(({ overseer }) => overseer === session).map(crew), left: rows.filter(({ overseer, hasPhase }) => overseer !== session && !hasPhase).map(crew) };
  });
}

export const crewName = ({ spec }: { spec?: string }): string => spec === undefined ? "board's crew" : `${spec} crew`;
