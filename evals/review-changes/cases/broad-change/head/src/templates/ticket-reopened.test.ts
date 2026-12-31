import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { ticketReopened } from "./ticket-reopened.ts";

const fields = {
  customer: "Mia",
  ticket: "4711",
};

test("builds the message", () => {
  const message = ticketReopened.build(fields);

  assert.equal(message.subject, "Ticket #4711 is open again");
  assert.deepEqual(message.lines, [
    "Mia opened ticket #4711 again.",
  ]);
});

test("adds the reason when it is known", () => {
  const message = ticketReopened.build({ ...fields, reason: "It broke again." });

  assert.deepEqual(message.lines, [
    "Mia opened ticket #4711 again.",
    "Reason: It broke again.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(ticketReopened.build(fields).action, {
    label: "Open the ticket",
    path: "/tickets/4711",
  });
});

test("encodes the ticket in the link", () => {
  const message = ticketReopened.build({ ...fields, ticket: "a/b c" });

  assert.equal(message.action?.path, "/tickets/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(ticketReopened.build({ ...fields, reason: "It broke again." }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Mia opened ticket #4711 again.",
    "Reason: It broke again.",
    "Open the ticket: https://desk.example.com/tickets/4711",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(ticketReopened.build({ ...fields, reason: "It broke again." }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Mia opened ticket #4711 again.</p>",
    "<p>Reason: It broke again.</p>",
    "<p><a href=\"https://desk.example.com/tickets/4711\">Open the ticket</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => ticketReopened.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to agents", () => {
  assert.equal(ticketReopened.audience, "agent");
  assert.deepEqual(ticketReopened.channels, ["app"]);
  assert.equal(ticketReopened.mandatory, false);
});
