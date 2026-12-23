export interface PrSyncRequest {
  action: "pr-sync";
  spec: string;
  group: string;
  number: number;
  headRefOid: string;
}

