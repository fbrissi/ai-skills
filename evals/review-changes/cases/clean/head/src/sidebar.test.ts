import assert from "node:assert/strict";
import { test } from "node:test";

import { sidebarEntry } from "./sidebar.ts";

test("shows the name and the open tasks", () => {
  assert.equal(sidebarEntry({ name: "Website", openTasks: 3 }), "Website (3)");
});

test("shortens a long name and keeps the open tasks", () => {
  assert.equal(sidebarEntry({ name: "Website relaunch for the spring season", openTasks: 12 }), "Website relaunch for th… (12)");
});
