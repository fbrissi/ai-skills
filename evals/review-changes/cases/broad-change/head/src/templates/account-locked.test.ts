import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { accountLocked } from "./account-locked.ts";

const fields = {
  name: "Mia",
  attempts: "5",
};

test("builds the message", () => {
  const message = accountLocked.build(fields);

  assert.equal(message.subject, "Your account is locked");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Somebody entered a wrong password 5 times, so we locked your account.",
  ]);
});

test("adds the place when it is known", () => {
  const message = accountLocked.build({ ...fields, place: "Lisbon" });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Somebody entered a wrong password 5 times, so we locked your account.",
    "The last attempt came from Lisbon.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(accountLocked.build(fields).action, {
    label: "Unlock the account",
    path: "/account/unlock",
  });
});

test("renders as plain text", () => {
  const text = renderText(accountLocked.build({ ...fields, place: "Lisbon" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "Somebody entered a wrong password 5 times, so we locked your account.",
    "The last attempt came from Lisbon.",
    "Unlock the account: https://desk.example.com/account/unlock",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(accountLocked.build({ ...fields, place: "Lisbon" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>Somebody entered a wrong password 5 times, so we locked your account.</p>",
    "<p>The last attempt came from Lisbon.</p>",
    "<p><a href=\"https://desk.example.com/account/unlock\">Unlock the account</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => accountLocked.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(accountLocked.audience, "customer");
  assert.deepEqual(accountLocked.channels, ["email", "sms"]);
  assert.equal(accountLocked.mandatory, true);
});
