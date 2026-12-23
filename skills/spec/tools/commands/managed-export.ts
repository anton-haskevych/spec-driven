export interface ExportRequest {
  action: "export" | "unjoin";
  generation: string;
  spec: string;
  tip: string;
  head: string;
  branch: string;
}

