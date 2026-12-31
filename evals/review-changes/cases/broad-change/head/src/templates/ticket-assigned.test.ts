import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { ticketAssigned } from "./ticket-assigned.ts";

const fields = {
  ticket: "4711",
  title: "Parcel is late",
};

test("builds the message", () => {
  const message = ticketAssigned.build(fields);

  assert.equal(message.subject, "Ticket #4711 is yours");
  assert.deepEqual(message.lines, [
    "You are now responsible for ticket #4711: Parcel is late",
  ]);
});

test("adds the due when it is known", () => {
  const message = ticketAssigned.build({ ...fields, due: "today, 17:00" });

  assert.deepEqual(message.lines, [
    "You are now responsible for ticket #4711: Parcel is late",
    "The customer expects an answer by today, 17:00.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(ticketAssigned.build(fields).action, {
    label: "Open the ticket",
    path: "/tickets/4711",
  });
});

test("encodes the ticket in the link", () => {
  const message = ticketAssigned.build({ ...fields, ticket: "a/b c" });

  assert.equal(message.action?.path, "/tickets/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(ticketAssigned.build({ ...fields, due: "today, 17:00" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "You are now responsible for ticket #4711: Parcel is late",
    "The customer expects an answer by today, 17:00.",
    "Open the ticket: https://desk.example.com/tickets/4711",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(ticketAssigned.build({ ...fields, due: "today, 17:00" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>You are now responsible for ticket #4711: Parcel is late</p>",
    "<p>The customer expects an answer by today, 17:00.</p>",
    "<p><a href=\"https://desk.example.com/tickets/4711\">Open the ticket</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => ticketAssigned.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to agents", () => {
  assert.equal(ticketAssigned.audience, "agent");
  assert.deepEqual(ticketAssigned.channels, ["app", "email"]);
  assert.equal(ticketAssigned.mandatory, false);
});
