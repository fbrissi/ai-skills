import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { commentAdded } from "./comment-added.ts";

const fields = {
  name: "Mia",
  agent: "Noah",
  ticket: "4711",
};

test("builds the message", () => {
  const message = commentAdded.build(fields);

  assert.equal(message.subject, "Noah answered your request #4711");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Noah answered your request.",
  ]);
});

test("adds the excerpt when it is known", () => {
  const message = commentAdded.build({ ...fields, excerpt: "The parcel left today." });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Noah answered your request.",
    "“The parcel left today.”",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(commentAdded.build(fields).action, {
    label: "Read the answer",
    path: "/requests/4711",
  });
});

test("encodes the ticket in the link", () => {
  const message = commentAdded.build({ ...fields, ticket: "a/b c" });

  assert.equal(message.action?.path, "/requests/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(commentAdded.build({ ...fields, excerpt: "The parcel left today." }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "Noah answered your request.",
    "“The parcel left today.”",
    "Read the answer: https://desk.example.com/requests/4711",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(commentAdded.build({ ...fields, excerpt: "The parcel left today." }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>Noah answered your request.</p>",
    "<p>“The parcel left today.”</p>",
    "<p><a href=\"https://desk.example.com/requests/4711\">Read the answer</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => commentAdded.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(commentAdded.audience, "customer");
  assert.deepEqual(commentAdded.channels, ["email", "app"]);
  assert.equal(commentAdded.mandatory, false);
});
