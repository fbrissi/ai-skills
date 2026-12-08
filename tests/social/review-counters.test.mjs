import assert from "node:assert/strict";
import { test } from "node:test";
import { issueBody } from "../../.rulesync/skills/social-review/scripts/review-batch.mjs";
import { item, manifest } from "./helpers.mjs";

test("review issue lists which items answer a competitor move (Counters lines of notes)", () => {
  const answering = item({ id: "a", notes: "brief: recorrência\nCounters: ca-1 (Acme: instagram:17900)\ncounters: ca-2 (keyword: youtube:vid2)" });
  const plain = item({ id: "b", notes: "brief only" });
  const pt = issueBody(manifest("facebook", [answering, plain]));
  assert.match(pt, /Responde à concorrência: ca-1 \(Acme: instagram:17900\); ca-2 \(keyword: youtube:vid2\)/);
  assert.equal(pt.match(/Responde à concorrência/g).length, 1);
  assert.match(issueBody(manifest("facebook", [answering], { language: "en" })), /Answers a competitor move: ca-1/);
});
