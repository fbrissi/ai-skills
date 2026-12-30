import { toRange } from "./lib/range.js";

export function createClient({ baseUrl }) {
  return {
    async list(options = {}) {
      const response = await fetch(new URL("/records", baseUrl), {
        headers: { range: toRange(options) },
      });
      if (!response.ok) {
        throw new Error(`Records request failed with status ${response.status}`);
      }
      return response.json();
    },
  };
}
