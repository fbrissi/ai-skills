export interface RecordRow {
  id: string;
  name: string;
  updatedAt: string;
}

export interface ListOptions {
  offset?: number;
  limit?: number;
}

export interface RecordsClient {
  list(options?: ListOptions): Promise<RecordRow[]>;
}

export function createClient(options: { baseUrl: string }): RecordsClient;
