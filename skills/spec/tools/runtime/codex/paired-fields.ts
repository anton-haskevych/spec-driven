import { type ManagedBoardRequest } from "../../commands/managed-board";

export type PairedField = Required<Extract<ManagedBoardRequest, { action: "field" }>>;

