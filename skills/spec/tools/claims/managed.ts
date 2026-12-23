import type { RuntimeBoardInputs } from "../board/load";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { SessionRef } from "../runtime/sessions";
import { type ClaimRequest, type Reservation } from "./managed-owner";
import type { Holder } from "./remote-payload";

export type { ClaimRequest, Reservation };

export type ClaimPreview = Omit<Extract<ClaimRequest, { expected: Reservation }>, "expected">;

export interface ManagedClaimDeps {
  own: SessionRef;
  holder: Holder;
  runner: Runner;
  verifyLease(): Result<true>;
  read(): Promise<Result<RuntimeBoardInputs>>;
  now(): string;
}

