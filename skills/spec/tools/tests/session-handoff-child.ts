import type { RuntimeId } from "../runtime/sessions";

export interface SessionLeg {
  cwd: string;
  home: string;
  reviewer: string;
  origin: string;
  runtime: RuntimeId;
  sessionId: string;
  interrupt: boolean;
}

