import assert from "node:assert/strict";
import { test } from "node:test";

import { renderHtml, renderText } from "./render.ts";

const message = { subject: "News", lines: ["Tom & Mia", "2 < 3"], action: { label: "Open", path: "/a?b=1&c=2" } };

test("renders plain text", () => {
  assert.equal(renderText(message, "https://desk.example.com"), "Tom & Mia\n\n2 < 3\n\nOpen: https://desk.example.com/a?b=1&c=2");
});

test("escapes HTML", () => {
  assert.equal(
    renderHtml(message, "https://desk.example.com"),
    '<p>Tom &amp; Mia</p>\n<p>2 &lt; 3</p>\n<p><a href="https://desk.example.com/a?b=1&amp;c=2">Open</a></p>',
  );
});
