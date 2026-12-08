// Minimal X API v2 client for posting as one account with an OAuth 2.0 user access token (authorization code with
// PKCE, scopes tweet.read tweet.write users.read media.write offline.access): one refresh per run, media upload
// (simple for images, chunked for video), posts, and the account's recent posts for the duplicate check. Counts every
// request. Never prints tokens.
import { chmodSync, writeFileSync } from "node:fs";

export const API = "https://api.x.com/2";
export const AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
export const TOKEN_URL = "https://api.x.com/2/oauth2/token";
export const SCOPES = ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"];
/** APPEND segment size: X accepts up to 8 MB per multipart segment. */
export const CHUNK_BYTES = 4 * 1024 * 1024;

export class XError extends Error {
  constructor(message, { status, network = false } = {}) {
    super(message);
    this.status = status;
    this.network = network;
  }
}

/**
 * Credentials from the environment: X_CLIENT_ID and X_CLIENT_SECRET (confidential client), X_REFRESH_TOKEN, and
 * X_REFRESH_TOKEN_OUT, the file the rotated refresh token is written to for the workflow to store. Every refresh
 * returns a new refresh token and the old one stops working, so a run without somewhere to keep it is refused before
 * the refresh spends the stored one.
 */
export function xEnv(env = process.env) {
  const values = { clientId: env.X_CLIENT_ID, clientSecret: env.X_CLIENT_SECRET, refreshToken: env.X_REFRESH_TOKEN, refreshTokenOut: env.X_REFRESH_TOKEN_OUT };
  const missing = [["X_CLIENT_ID", values.clientId], ["X_CLIENT_SECRET", values.clientSecret], ["X_REFRESH_TOKEN", values.refreshToken], ["X_REFRESH_TOKEN_OUT", values.refreshTokenOut]].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new XError(`missing environment variables: ${missing.join(", ")}`);
  return values;
}

export const basicAuth = (clientId, clientSecret) => `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;

/** Writes a refresh token to a file only the owner can read; the value never reaches the output. */
export function saveRefreshToken(path, token) {
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

async function tokenRequest(fields, { clientId, clientSecret }, fetchImpl) {
  const response = await fetchImpl(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", authorization: basicAuth(clientId, clientSecret) }, body: new URLSearchParams({ ...fields, client_id: clientId }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new XError(`X OAuth ${response.status}: ${body.error ?? "error"}${body.error_description ? ` (${body.error_description})` : ""}`, { status: response.status });
  return body;
}

/**
 * Exchanges the refresh token for an access token (about two hours, enough for the whole run) once per run, and
 * writes the new refresh token, alone on one line, to refreshTokenOut before anything is posted (only when X returned
 * one; no file means the stored token is unchanged).
 */
export async function refreshAccessToken({ clientId, clientSecret, refreshToken, refreshTokenOut }, fetchImpl = fetch) {
  const body = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken }, { clientId, clientSecret }, fetchImpl);
  const rotated = Boolean(body.refresh_token && body.refresh_token !== refreshToken);
  if (body.refresh_token) saveRefreshToken(refreshTokenOut, body.refresh_token);
  return { token: body.access_token, rotated, saved: Boolean(body.refresh_token) };
}

/** The authorization code exchange of the optional PKCE re-authorization (authorize-x.mjs). */
export async function exchangeCode({ code, verifier, redirectUri, clientId, clientSecret }, fetchImpl = fetch) {
  const body = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }, { clientId, clientSecret }, fetchImpl);
  if (!body.refresh_token) throw new XError("X returned no refresh token; the authorization must include the offline.access scope");
  return body;
}

export class XClient {
  constructor({ token, fetchImpl = fetch }) {
    this.token = token;
    this.fetch = fetchImpl;
    this.calls = 0;
  }

  async request(method, path, { query, json, form } = {}) {
    const url = new URL(`${API}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
    this.calls += 1;
    const headers = { authorization: `Bearer ${this.token}` };
    let body;
    if (json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(json);
    } else if (form) body = form;
    let response;
    try {
      response = await this.fetch(url.toString(), { method, headers, body });
    } catch (error) {
      throw new XError(`X network error on ${method} ${url.pathname}: ${error.message}`, { network: true });
    }
    const text = await response.text().catch(() => "");
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    if (!response.ok) {
      const detail = data.detail ?? data.title ?? data.errors?.[0]?.message ?? data.raw ?? "error";
      throw new XError(`X API ${response.status} ${method} ${url.pathname}: ${detail}`, { status: response.status });
    }
    return data;
  }

  /** Simple upload (images): multipart media and media_category tweet_image; returns the media id. */
  async uploadImage(bytes, type = "image/jpeg") {
    const form = new FormData();
    form.append("media", new Blob([bytes], { type }), "media");
    form.append("media_category", "tweet_image");
    const { data } = await this.request("POST", "/media/upload", { form });
    if (!data?.id) throw new XError("media upload returned no id");
    return data.id;
  }

  /** Chunked upload (video): initialize, append segments, finalize; returns the media id (it may still be processing). */
  async uploadVideo(bytes, type = "video/mp4") {
    const { data } = await this.request("POST", "/media/upload/initialize", { json: { media_type: type, total_bytes: bytes.length, media_category: "tweet_video" } });
    if (!data?.id) throw new XError("media initialize returned no id");
    for (let index = 0, offset = 0; offset < bytes.length; index += 1, offset += CHUNK_BYTES) {
      const form = new FormData();
      form.append("segment_index", String(index));
      form.append("media", new Blob([bytes.subarray(offset, offset + CHUNK_BYTES)], { type: "application/octet-stream" }), "chunk");
      await this.request("POST", `/media/upload/${data.id}/append`, { form });
    }
    const finalized = await this.request("POST", `/media/upload/${data.id}/finalize`);
    return { id: data.id, processing: finalized.data?.processing_info ?? null };
  }

  /** Waits until an uploaded video finished processing (STATUS polls); images need no wait. */
  async waitProcessed(mediaId, processing, { sleep, timeoutMs }) {
    const deadline = Date.now() + timeoutMs;
    let info = processing;
    while (info && info.state !== "succeeded") {
      if (info.state === "failed") throw new XError(`media ${mediaId} processing failed${info.error?.message ? `: ${info.error.message}` : ""}`);
      if (Date.now() > deadline) throw new XError(`media ${mediaId} not processed after ${Math.round(timeoutMs / 1000)} s (${info.state})`);
      await sleep(Math.max(1, info.check_after_secs ?? 5) * 1000);
      info = (await this.request("GET", "/media/upload", { query: { command: "STATUS", media_id: mediaId } })).data?.processing_info ?? null;
    }
  }

  /** POST /2/tweets; returns the post id. */
  async createPost({ text, mediaIds = [], replyTo = null, madeWithAi = false }) {
    const body = { text, ...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}), ...(replyTo ? { reply: { in_reply_to_tweet_id: replyTo } } : {}), ...(madeWithAi ? { made_with_ai: true } : {}) };
    const { data } = await this.request("POST", "/tweets", { json: body });
    if (!data?.id) throw new XError("post created without an id");
    return data.id;
  }

  async userId() {
    this.me ??= (await this.request("GET", "/users/me")).data?.id;
    if (!this.me) throw new XError("users/me returned no id");
    return this.me;
  }

  /** The account's latest posts with their links and reply references, for the duplicate check. */
  async recentPosts(count = 20) {
    const id = await this.userId();
    const { data } = await this.request("GET", `/users/${id}/tweets`, { query: { max_results: String(count), "tweet.fields": "created_at,entities,referenced_tweets" } });
    return data ?? [];
  }
}

export const postUrl = (id) => `https://x.com/i/web/status/${id}`;
