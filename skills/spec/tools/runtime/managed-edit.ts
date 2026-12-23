import { type ManagedClaimDeps } from "../claims/managed";
import { type WriterContext } from "./writer-contract";

export type EditDeps = Omit<ManagedClaimDeps, "verifyLease"> & Pick<WriterContext, "installations" | "inspectCandidate">;

