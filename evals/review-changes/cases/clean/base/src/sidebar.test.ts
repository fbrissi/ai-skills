import assert from "node:assert/strict";
import { test } from "node:test";

import { sidebarEntry } from "./sidebar.ts";

test("shows the name and the open tasks", () => {
  assert.equal(sidebarEntry({ name: "Website", openTasks: 3 }), "Website (3)");
});
