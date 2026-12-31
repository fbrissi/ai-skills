import { createClient, type RecordRow } from "@orchard/records-client";

const PAGE_SIZE = 500;

const client = createClient({ baseUrl: process.env.RECORDS_URL ?? "http://localhost:8080" });

export async function exportRecords(write: (row: RecordRow) => Promise<void>): Promise<number> {
  let offset = 0;

  for (;;) {
    const rows = await client.list({ offset, limit: PAGE_SIZE });
    for (const row of rows) {
      await write(row);
    }
    offset += rows.length;

    if (rows.length < PAGE_SIZE) {
      return offset;
    }
  }
}
