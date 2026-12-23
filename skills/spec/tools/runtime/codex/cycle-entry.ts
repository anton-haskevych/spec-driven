import { type ManagedBoardRequest } from "../../commands/managed-board";
import { type SyncRequest } from "../../commands/managed-sync";
import { type EndOperation } from "./managed-end";
import { type OwnershipEntryRequest } from "./ownership-entry";

type SyncDocs = { action: "sync-docs"; generation: string; request: SyncRequest };
export type CycleEntryRequest = Omit<OwnershipEntryRequest, "operation"> & { operation: ManagedBoardRequest | EndOperation | SyncDocs };

