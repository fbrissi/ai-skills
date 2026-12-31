import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { agentMentioned } from "./agent-mentioned.ts";

const fields = {
  author: "Noah",
  ticket: "4711",
};

test("builds the message", () => {
  const message = agentMentioned.build(fields);

  assert.equal(message.subject, "Noah mentioned you in #4711");
  assert.deepEqual(message.lines, [
    "Noah mentioned you in a note on ticket #4711.",
  ]);
});

test("adds the excerpt when it is known", () => {
  const message = agentMentioned.build({ ...fields, excerpt: "Can you check the invoice?" });

  assert.deepEqual(message.lines, [
    "Noah mentioned you in a note on ticket #4711.",
    "“Can you check the invoice?”",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(agentMentioned.build(fields).action, {
    label: "Open the note",
    path: "/tickets/4711",
  });
});

test("encodes the ticket in the link", () => {
  const message = agentMentioned.build({ ...fields, ticket: "a/b c" });

  assert.equal(message.action?.path, "/tickets/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(agentMentioned.build({ ...fields, excerpt: "Can you check the invoice?" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Noah mentioned you in a note on ticket #4711.",
    "“Can you check the invoice?”",
    "Open the note: https://desk.example.com/tickets/4711",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(agentMentioned.build({ ...fields, excerpt: "Can you check the invoice?" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Noah mentioned you in a note on ticket #4711.</p>",
    "<p>“Can you check the invoice?”</p>",
    "<p><a href=\"https://desk.example.com/tickets/4711\">Open the note</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => agentMentioned.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to agents", () => {
  assert.equal(agentMentioned.audience, "agent");
  assert.deepEqual(agentMentioned.channels, ["app"]);
  assert.equal(agentMentioned.mandatory, false);
});
