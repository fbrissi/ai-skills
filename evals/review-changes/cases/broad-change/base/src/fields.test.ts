import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError, required } from "./fields.ts";

test("returns the field", () => {
  assert.equal(required({ name: "Mia" }, "name"), "Mia");
});

test("rejects a field that is missing or empty", () => {
  assert.throws(() => required({}, "name"), MissingFieldError);
  assert.throws(() => required({ name: "" }, "name"), MissingFieldError);
});
