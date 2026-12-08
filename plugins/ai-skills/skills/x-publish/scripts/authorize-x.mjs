#!/usr/bin/env node
// Optional local re-authorization of the X account x-publish posts as (the first refresh token usually comes from the
// X developer console for the app owner's account): OAuth 2.0 authorization code with PKCE (S256) and
// a http://127.0.0.1:<port>/callback redirect. Open the printed URL, approve, and the refresh token is written to the
// output file (mode 600). Prints only where it was saved, never the token.
// Usage: authorize-x.mjs [--port 8723] [--out <file>]  (default out: X_REFRESH_TOKEN_OUT, else .x-refresh-token)
// Env: X_CLIENT_ID, X_CLIENT_SECRET. Register http://127.0.0.1:<port>/callback as a callback URL of the X app.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { AUTHORIZE_URL, exchangeCode, saveRefreshToken, SCOPES, XError } from "./x.mjs";
import { isMain } from "./social-manifest.mjs";

const base64url = (buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** PKCE verifier (43 characters) and its S256 challenge. */
export function pkcePair(bytes = randomBytes(32)) {
  const verifier = base64url(bytes);
  return { verifier, challenge: base64url(createHash("sha256").update(verifier).digest()) };
}

export function authorizeUrl({ clientId, redirectUri, state, challenge, scopes = SCOPES }) {
  const url = new URL(AUTHORIZE_URL);
  for (const [key, value] of Object.entries({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, scope: scopes.join(" "), state, code_challenge: challenge, code_challenge_method: "S256" })) url.searchParams.set(key, value);
  return url.toString();
}

/** Handles the redirect: checks state, exchanges the code, saves the refresh token. Returns the HTTP answer. */
export async function handleCallback(requestUrl, { state, verifier, redirectUri, clientId, clientSecret, out, fetchImpl = fetch }) {
  const params = new URL(requestUrl, redirectUri).searchParams;
  if (params.get("error")) return { status: 400, done: true, error: `authorization refused: ${params.get("error")}` };
  if (params.get("state") !== state) return { status: 400, done: false, error: "state mismatch; ignored" };
  const code = params.get("code");
  if (!code) return { status: 400, done: false, error: "no code in the callback; ignored" };
  const body = await exchangeCode({ code, verifier, redirectUri, clientId, clientSecret }, fetchImpl);
  saveRefreshToken(out, body.refresh_token);
  return { status: 200, done: true, saved: out };
}

function flag(argv, name) {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
}

export function main(argv, { env = process.env, out = process.stdout } = {}) {
  if (!env.X_CLIENT_ID || !env.X_CLIENT_SECRET) throw new XError("set X_CLIENT_ID and X_CLIENT_SECRET");
  const port = Number(flag(argv, "port") ?? 8723);
  const file = resolve(flag(argv, "out") ?? env.X_REFRESH_TOKEN_OUT ?? ".x-refresh-token");
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const { verifier, challenge } = pkcePair();
  const state = base64url(randomBytes(16));
  const context = { state, verifier, redirectUri, clientId: env.X_CLIENT_ID, clientSecret: env.X_CLIENT_SECRET, out: file };
  return new Promise((done, fail) => {
    const server = createServer(async (request, response) => {
      if (!request.url.startsWith("/callback")) {
        response.writeHead(404).end();
        return;
      }
      try {
        const result = await handleCallback(request.url, context);
        response.writeHead(result.status, { "content-type": "text/plain; charset=utf-8" }).end(result.error ?? "Authorized. You can close this tab.\n");
        if (!result.done) return;
        server.close();
        if (result.error) fail(new XError(result.error));
        else {
          out.write(`saved the X refresh token to ${result.saved} (mode 600; value not printed). Store it in the X_REFRESH_TOKEN secret, then delete the file.\n`);
          done(0);
        }
      } catch (error) {
        response.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end("Authorization failed; see the terminal.\n");
        server.close();
        fail(error);
      }
    });
    server.listen(port, "127.0.0.1", () => {
      out.write(`Callback URL to register in the X app: ${redirectUri}\nOpen this URL, sign in as the posting account, and approve:\n${authorizeUrl({ clientId: env.X_CLIENT_ID, redirectUri, state, challenge })}\n`);
    });
  });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
