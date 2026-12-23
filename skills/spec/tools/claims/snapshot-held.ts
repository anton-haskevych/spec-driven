import type { SessionRef } from "../runtime/sessions";

export interface SessionPhaseClaim {
  spec: string;
  phase: string;
  ref: SessionRef;
  sessionName?: string;
}

