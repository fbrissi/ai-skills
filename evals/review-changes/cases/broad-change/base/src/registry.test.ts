import assert from "node:assert/strict";
import { test } from "node:test";

import { kinds } from "./registry.ts";

const SUBJECT_LENGTH = 70;

const sample = {
  name: "Mia",
  ticket: "4711",
  title: "Parcel is late",
  token: "k3-9x",
};

test("every kind builds a message that fits an inbox", () => {
  for (const kind of Object.values(kinds)) {
    const message = kind.build(sample);

    assert.ok(message.subject.length <= SUBJECT_LENGTH, message.subject);
    assert.ok(message.lines.length > 0);
  }
});
