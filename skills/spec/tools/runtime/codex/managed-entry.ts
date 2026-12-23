import type { SessionRef } from "../sessions";
import { type EntryOperation } from "./managed-entry-intent";
import { type OwnershipEntryRequest } from "./ownership-entry";

export type ManagedEntryRequest = Omit<OwnershipEntryRequest, "operation"> & { operation: EntryOperation; expectedOwn?: SessionRef };

