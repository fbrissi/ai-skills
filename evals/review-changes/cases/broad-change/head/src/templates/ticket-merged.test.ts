import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { ticketMerged } from "./ticket-merged.ts";

const fields = {
  name: "Mia",
  ticket: "4711",
  target: "4702",
};

test("builds the message", () => {
  const message = ticketMerged.build(fields);

  assert.equal(message.subject, "Your request #4711 continues as #4702");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Your requests #4711 and #4702 are about the same topic, so we continue in #4702.",
  ]);
});

test("adds the agent when it is known", () => {
  const message = ticketMerged.build({ ...fields, agent: "Noah" });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Your requests #4711 and #4702 are about the same topic, so we continue in #4702.",
    "Noah takes care of it.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(ticketMerged.build(fields).action, {
    label: "See the request",
    path: "/requests/4702",
  });
});

test("encodes the target in the link", () => {
  const message = ticketMerged.build({ ...fields, target: "a/b c" });

  assert.equal(message.action?.path, "/requests/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(ticketMerged.build({ ...fields, agent: "Noah" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "Your requests #4711 and #4702 are about the same topic, so we continue in #4702.",
    "Noah takes care of it.",
    "See the request: https://desk.example.com/requests/4702",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(ticketMerged.build({ ...fields, agent: "Noah" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>Your requests #4711 and #4702 are about the same topic, so we continue in #4702.</p>",
    "<p>Noah takes care of it.</p>",
    "<p><a href=\"https://desk.example.com/requests/4702\">See the request</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => ticketMerged.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(ticketMerged.audience, "customer");
  assert.deepEqual(ticketMerged.channels, ["email", "app"]);
  assert.equal(ticketMerged.mandatory, false);
});
