// Minimal Threads API client: form posts with the access token in the body, GETs with it in the query, and the
// long-lived token refresh. Never prints tokens.
import { chmodSync, writeFileSync } from "node:fs";

export const DEFAULT_BASE = "https://graph.threads.com/v1.0";
export const REFRESH_URL = "https://graph.threads.com/refresh_access_token";

export class ThreadsError extends Error {
  constructor(message, { status, network = false } = {}) {
    super(message);
    this.status = status;
    this.network = network;
  }
}

export function threadsEnv(env = process.env) {
  const values = { token: env.THREADS_ACCESS_TOKEN, userId: env.THREADS_USER_ID, base: (env.THREADS_GRAPH_URL || DEFAULT_BASE).replace(/\/$/, "") };
  const missing = [["THREADS_ACCESS_TOKEN", values.token], ["THREADS_USER_ID", values.userId]].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new ThreadsError(`missing environment variables: ${missing.join(", ")}`);
  return values;
}

/**
 * Refreshes a long-lived token (valid 60 days; refreshable once it is at least 24 hours old) and writes the new one
 * to `out` (mode 600) for the workflow to store. Returns the new token and its lifetime in seconds.
 */
export async function refreshToken(token, out, fetchImpl = fetch) {
  const url = new URL(REFRESH_URL);
  url.searchParams.set("grant_type", "th_refresh_token");
  url.searchParams.set("access_token", token);
  const response = await fetchImpl(url.toString(), { method: "GET" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new ThreadsError(`Threads token refresh ${response.status}: ${body.error?.message ?? "error"}`, { status: response.status });
  writeFileSync(out, `${body.access_token}\n`, { mode: 0o600 });
  chmodSync(out, 0o600);
  return { token: body.access_token, expiresIn: body.expires_in ?? null };
}

export class ThreadsClient {
  constructor({ token, base = DEFAULT_BASE, fetchImpl = fetch }) {
    this.token = token;
    this.base = base;
    this.fetch = fetchImpl;
  }

  async call(method, path, fields = {}) {
    const url = new URL(`${this.base}/${path}`);
    const init = { method };
    if (method === "GET") {
      for (const [key, value] of Object.entries({ ...fields, access_token: this.token })) url.searchParams.set(key, value);
    } else {
      init.headers = { "content-type": "application/x-www-form-urlencoded" };
      init.body = new URLSearchParams({ ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value)])), access_token: this.token });
    }
    let response;
    try {
      response = await this.fetch(url.toString(), init);
    } catch (error) {
      throw new ThreadsError(`Threads network error on ${method} /${path}: ${error.message}`, { network: true });
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) throw new ThreadsError(`Threads API ${response.status} ${method} /${path}: ${body.error?.message ?? "error"}`, { status: response.status });
    return body;
  }

  get(path, fields) {
    return this.call("GET", path, fields);
  }

  post(path, fields) {
    return this.call("POST", path, fields);
  }
}
