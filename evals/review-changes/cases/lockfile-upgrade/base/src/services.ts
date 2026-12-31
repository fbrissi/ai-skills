import type { Services } from "./importChanges.ts";

const api = process.env.WAREHOUSE_URL ?? "http://localhost:8080";

async function call(path: string, body?: unknown): Promise<Response> {
  const response = await fetch(new URL(path, api), body === undefined ? {} : { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  if (!response.ok) {
    throw new Error(`${path} failed with status ${response.status}`);
  }
  return response;
}

export const supplier: Services["supplier"] = {
  changesAfter: async (position) => (await call(`/supplier/changes?after=${position}`)).json(),
};

export const stock: Services["stock"] = {
  add: async (sku, difference) => {
    await call("/stock/changes", { sku, difference });
  },
};

export const positions: Services["positions"] = {
  read: async () => (await (await call("/positions/supplier")).json()).position,
  save: async (position) => {
    await call("/positions/supplier", { position });
  },
};
