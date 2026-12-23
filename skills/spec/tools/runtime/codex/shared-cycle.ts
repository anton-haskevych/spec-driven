import type { SessionRef } from "../sessions";
import type { EntryReceipt } from "./entry-success";
import { type ManagedEntryRequest } from "./managed-entry";
import { type EntryOperation } from "./managed-entry-intent";

type Start = ManagedEntryRequest & { expectedOwn: SessionRef };
type SyncReceipt = { binding: string; digest: string };
export type SharedCycleRequest = Omit<Start, "operation"> & Pick<EntryOperation, "shared" | "generation" | "target">
  & { args: readonly string[] } & (
    | { action: "resume" | "execute"; confirmed?: never; orientation?: never; receipt?: never; note?: never; syncReceipt?: never }
    | { action: "confirm"; confirmed: true; orientation: string; receipt?: never; note?: never; syncReceipt?: never }
    | { action: "sync"; confirmed: true; syncReceipt: SyncReceipt; orientation?: never; receipt?: never; note?: never }
    | { action: "file-note"; receipt: EntryReceipt; note: string; confirmed?: never; orientation?: never; syncReceipt?: never }
  );


