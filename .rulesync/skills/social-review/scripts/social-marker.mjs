// The hidden manifest marker of a review issue: base64(gzip(manifest JSON)) in an HTML comment. The last one wins.
import { gunzipSync } from "node:zlib";

export const MARKER = /<!-- social-content-manifest:v1:([A-Za-z0-9+/=]+) -->/g;

/** Far above any manifest that fits an issue body, and low enough that a crafted marker cannot fill the memory. */
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;

export const hasMarker = (text) => String(text ?? "").search(MARKER) >= 0;

/** The manifest in the last marker of a text, or null. */
export function decodeMarker(text) {
  const matches = [...String(text).matchAll(MARKER)];
  if (!matches.length) return null;
  return JSON.parse(gunzipSync(Buffer.from(matches.at(-1)[1], "base64"), { maxOutputLength: MAX_MANIFEST_BYTES }).toString("utf8"));
}
