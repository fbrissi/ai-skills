import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { ticketClosed } from "./ticket-closed.ts";

const fields = {
  name: "Mia",
  ticket: "4711",
  title: "Parcel is late",
};

test("builds the message", () => {
  const message = ticketClosed.build(fields);

  assert.equal(message.subject, "Your request #4711 was closed");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "We closed your request “Parcel is late”. Answer this message to open it again.",
  ]);
});

test("adds the solution when it is known", () => {
  const message = ticketClosed.build({ ...fields, solution: "The parcel was delivered." });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "We closed your request “Parcel is late”. Answer this message to open it again.",
    "The parcel was delivered.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(ticketClosed.build(fields).action, {
    label: "See the request",
    path: "/requests/4711",
  });
});

test("encodes the ticket in the link", () => {
  const message = ticketClosed.build({ ...fields, ticket: "a/b c" });

  assert.equal(message.action?.path, "/requests/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(ticketClosed.build({ ...fields, solution: "The parcel was delivered." }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "We closed your request “Parcel is late”. Answer this message to open it again.",
    "The parcel was delivered.",
    "See the request: https://desk.example.com/requests/4711",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(ticketClosed.build({ ...fields, solution: "The parcel was delivered." }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>We closed your request “Parcel is late”. Answer this message to open it again.</p>",
    "<p>The parcel was delivered.</p>",
    "<p><a href=\"https://desk.example.com/requests/4711\">See the request</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => ticketClosed.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(ticketClosed.audience, "customer");
  assert.deepEqual(ticketClosed.channels, ["email"]);
  assert.equal(ticketClosed.mandatory, false);
});
