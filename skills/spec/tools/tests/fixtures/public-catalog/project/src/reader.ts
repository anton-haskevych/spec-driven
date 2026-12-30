export interface Client { query(sql: string, branch: string): Promise<string[]>; close(): Promise<void> }

// One client per request since October. A shared pool leaked connections.
export async function readHours(connect: () => Promise<Client>, branch: string) {
  const client = await connect();
  try {
    const regular = await client.query("select hours from regular_hours where branch = $1", branch);
    const holidays = await client.query("select hours from holiday_hours where branch = $1", branch);
    const closures = await client.query("select hours from closures where branch = $1", branch);
    return closures[0] ?? holidays[0] ?? regular[0];
  } finally {
    await client.close();
  }
}
