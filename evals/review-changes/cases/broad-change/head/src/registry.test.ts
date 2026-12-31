import assert from "node:assert/strict";
import { test } from "node:test";

import { kinds } from "./registry.ts";

const SUBJECT_LENGTH = 70;

const sample = {
  name: "Mia",
  attempts: "5",
  place: "Lisbon",
  author: "Noah",
  ticket: "4711",
  excerpt: "Can you check the invoice?",
  agent: "Noah",
  invoice: "2026-118",
  days: "10",
  fee: "4.00 EUR",
  token: "k3-9x",
  device: "Firefox on Linux",
  title: "Sales in March",
  report: "r-88",
  rows: "1200",
  inviter: "Noah",
  team: "Returns",
  role: "reviewer",
  due: "today, 17:00",
  target: "4702",
  solution: "The parcel was delivered.",
  customer: "Mia",
  reason: "It broke again.",
};

test("every kind builds a message that fits an inbox", () => {
  for (const kind of Object.values(kinds)) {
    const message = kind.build(sample);

    assert.ok(message.subject.length <= SUBJECT_LENGTH, message.subject);
    assert.ok(message.lines.length > 0);
    assert.ok(message.action === undefined || message.action.path.startsWith("/"));
    assert.ok(kind.channels.length > 0);
  }
});
