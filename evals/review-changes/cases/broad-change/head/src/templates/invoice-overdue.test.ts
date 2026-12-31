import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { invoiceOverdue } from "./invoice-overdue.ts";

const fields = {
  name: "Mia",
  invoice: "2026-118",
  days: "10",
};

test("builds the message", () => {
  const message = invoiceOverdue.build(fields);

  assert.equal(message.subject, "Invoice 2026-118 is 10 days overdue");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "We have not received the payment of invoice 2026-118 yet. It was due 10 days ago.",
  ]);
});

test("adds the fee when it is known", () => {
  const message = invoiceOverdue.build({ ...fields, fee: "4.00 EUR" });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "We have not received the payment of invoice 2026-118 yet. It was due 10 days ago.",
    "We added a reminder fee of 4.00 EUR.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(invoiceOverdue.build(fields).action, {
    label: "Pay the invoice",
    path: "/invoices/2026-118",
  });
});

test("encodes the invoice in the link", () => {
  const message = invoiceOverdue.build({ ...fields, invoice: "a/b c" });

  assert.equal(message.action?.path, "/invoices/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(invoiceOverdue.build({ ...fields, fee: "4.00 EUR" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "We have not received the payment of invoice 2026-118 yet. It was due 10 days ago.",
    "We added a reminder fee of 4.00 EUR.",
    "Pay the invoice: https://desk.example.com/invoices/2026-118",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(invoiceOverdue.build({ ...fields, fee: "4.00 EUR" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>We have not received the payment of invoice 2026-118 yet. It was due 10 days ago.</p>",
    "<p>We added a reminder fee of 4.00 EUR.</p>",
    "<p><a href=\"https://desk.example.com/invoices/2026-118\">Pay the invoice</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => invoiceOverdue.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(invoiceOverdue.audience, "customer");
  assert.deepEqual(invoiceOverdue.channels, ["email"]);
  assert.equal(invoiceOverdue.mandatory, true);
});
