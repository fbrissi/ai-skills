// Minimal Threads API client: form posts with the access token in the body, GETs with it in the query, and the
// long-lived token refresh (60-day tokens, refreshable once at least 24 hours old). Never prints tokens.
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

/** A long-lived token can be refreshed once it is at least this old (Threads' rule). */
export const MIN_REFRESH_AGE_MS = 24 * 3600 * 1000;

export function threadsEnv(env = process.env) {
  const values = { token: env.THREADS_ACCESS_TOKEN, userId: env.THREADS_USER_ID, base: (env.THREADS_GRAPH_URL || DEFAULT_BASE).replace(/\/$/, ""), tokenOut: env.THREADS_ACCESS_TOKEN_OUT || null, refreshedAt: env.THREADS_TOKEN_REFRESHED_AT || null };
  if (values.refreshedAt && Number.isNaN(Date.parse(values.refreshedAt))) throw new ThreadsError("THREADS_TOKEN_REFRESHED_AT must be an ISO 8601 date-time");
  const missing = [["THREADS_ACCESS_TOKEN", values.token], ["THREADS_USER_ID", values.userId]].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new ThreadsError(`missing environment variables: ${missing.join(", ")}`);
  return values;
}

/**
 * Refreshes a long-lived token (valid 60 days from the refresh; refreshable once it is at least 24 hours old) and,
 * when `out` is given, writes the new one there alone on one line (mode 600) for the workflow to store. Returns the new
 * token and its lifetime in seconds.
 */
export async function refreshToken(token, out, fetchImpl = fetch) {
  const url = new URL(REFRESH_URL);
  url.searchParams.set("grant_type", "th_refresh_token");
  url.searchParams.set("access_token", token);
  const response = await fetchImpl(url.toString(), { method: "GET" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new ThreadsError(`Threads token refresh ${response.status}: ${body.error?.message ?? "error"}`, { status: response.status });
  if (out) {
    writeFileSync(out, `${body.access_token}\n`, { mode: 0o600 });
    chmodSync(out, 0o600);
  }
  return { token: body.access_token, expiresIn: body.expires_in ?? null };
}

/**
 * Keeps the 60-day token alive: skips when THREADS_TOKEN_REFRESHED_AT says it is less than 24 hours old (Threads
 * refuses those), else refreshes and writes the new token to THREADS_ACCESS_TOKEN_OUT. The old token keeps working
 * until it expires, so a missing OUT file or a refused refresh is a warning and the run goes on with the current token.
 * Returns {token, message}; the message never contains a token.
 */
export async function refreshIfDue({ token, tokenOut, refreshedAt }, { now = new Date(), fetchImpl = fetch } = {}) {
  if (refreshedAt && now.getTime() - Date.parse(refreshedAt) < MIN_REFRESH_AGE_MS) return { token, refreshed: false, message: "Threads token refreshed less than 24 hours ago; no refresh this run" };
  try {
    const result = await refreshToken(token, tokenOut, fetchImpl);
    const days = result.expiresIn ? ` for ${Math.round(result.expiresIn / 86400)} days` : "";
    return { token: result.token, refreshed: true, message: tokenOut ? `refreshed the Threads token${days}; written to THREADS_ACCESS_TOKEN_OUT (value not printed); store it in THREADS_ACCESS_TOKEN` : `warning: refreshed the Threads token${days}, but THREADS_ACCESS_TOKEN_OUT is not set, so the new token was not kept; the current one works until it expires` };
  } catch (error) {
    return { token, refreshed: false, message: `warning: Threads token not refreshed (${error.message}); the current token works until it expires (a token under 24 hours old cannot be refreshed)` };
  }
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
