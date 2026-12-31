// The hidden manifest marker of a review issue: base64(gzip(manifest JSON)) in an HTML comment. The last one wins.
import { gunzipSync } from "node:zlib";

export const MARKER = /<!-- social-content-manifest:v1:([A-Za-z0-9+/=]+) -->/g;

/** The manifest in the last marker of a text, or null. */
export function decodeMarker(text) {
  const matches = [...String(text).matchAll(MARKER)];
  if (!matches.length) return null;
  return JSON.parse(gunzipSync(Buffer.from(matches.at(-1)[1], "base64")).toString("utf8"));
}
