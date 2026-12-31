import assert from "node:assert/strict";
import { test } from "node:test";

import { shorten } from "./shorten.ts";

test("keeps a text that fits", () => {
  assert.equal(shorten("Website", 7), "Website");
});

test("cuts a longer text and marks the cut", () => {
  assert.equal(shorten("Website relaunch", 10), "Website r…");
});

test("leaves no space before the mark", () => {
  assert.equal(shorten("Website relaunch", 9), "Website…");
});

test("counts an emoji as one character", () => {
  assert.equal(shorten("🚀🚀🚀", 2), "🚀…");
});
