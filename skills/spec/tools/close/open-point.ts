// The kinds of open points, and what each means for the session.

interface About {
  // The work isn't safe without this session, so its phase stays taken.
  keepsWork: boolean;
  // `finish` does it by itself. `later`: nobody can now.
  settledBy: "finish" | "agent" | "person" | "later";
}

const FINISH: About = { keepsWork: true, settledBy: "finish" }, AGENT: About = { keepsWork: true, settledBy: "agent" }, LATER: About = { keepsWork: true, settledBy: "later" };
// The work is on the remote already, and somebody decides what becomes of it.
const DECISION: About = { keepsWork: false, settledBy: "person" };

const ABOUT = {
  "dirty-docs": AGENT, "dirty-code": AGENT, "no-note": AGENT, doctor: AGENT, "not-merged-up": AGENT, "still-claimed": AGENT, "holds-key": AGENT, unreadable: AGENT,
  status: FINISH, "unfinished-save": FINISH, unpushed: FINISH, "pending-docs": FINISH, "not-merged-back": FINISH,
  offline: LATER, slow: LATER, "pending-board": LATER,
  "code-on-main": { keepsWork: true, settledBy: "person" },
  "pr-closed": DECISION, "pr-base": DECISION, "code-after-merge": DECISION, "pr-not-opened": DECISION, "no-pr-group": DECISION,
} as const satisfies Record<string, About>;

export type PointCode = keyof typeof ABOUT;

export interface OpenPoint {
  code: PointCode;
  // For the person.
  thing: string;
  // For whoever settles it.
  next: string;
}

export const keepsWork = ({ code }: OpenPoint): boolean => ABOUT[code].keepsWork;
export const settledBy = ({ code }: OpenPoint): About["settledBy"] => ABOUT[code].settledBy;
