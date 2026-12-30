import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { passwordReset } from "./password-reset.ts";

const fields = {
  name: "Mia",
  token: "k3-9x",
};

test("builds the message", () => {
  const message = passwordReset.build(fields);

  assert.equal(message.subject, "Choose a new password");
  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Use the button to choose a new password. If you did not ask for it, you can ignore this message.",
    "The link works for 1 hour.",
  ]);
});

test("adds the device when it is known", () => {
  const message = passwordReset.build({ ...fields, device: "Firefox on Linux" });

  assert.deepEqual(message.lines, [
    "Hi Mia,",
    "Use the button to choose a new password. If you did not ask for it, you can ignore this message.",
    "The request came from Firefox on Linux.",
    "The link works for 1 hour.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(passwordReset.build(fields).action, {
    label: "Choose a password",
    path: "/password/k3-9x",
    expiresInHours: 1,
  });
});

test("encodes the token in the link", () => {
  const message = passwordReset.build({ ...fields, token: "a/b c" });

  assert.equal(message.action?.path, "/password/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(passwordReset.build({ ...fields, device: "Firefox on Linux" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Hi Mia,",
    "Use the button to choose a new password. If you did not ask for it, you can ignore this message.",
    "The request came from Firefox on Linux.",
    "The link works for 1 hour.",
    "Choose a password: https://desk.example.com/password/k3-9x",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(passwordReset.build({ ...fields, device: "Firefox on Linux" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Hi Mia,</p>",
    "<p>Use the button to choose a new password. If you did not ask for it, you can ignore this message.</p>",
    "<p>The request came from Firefox on Linux.</p>",
    "<p>The link works for 1 hour.</p>",
    "<p><a href=\"https://desk.example.com/password/k3-9x\">Choose a password</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => passwordReset.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to customers", () => {
  assert.equal(passwordReset.audience, "customer");
  assert.deepEqual(passwordReset.channels, ["email"]);
  assert.equal(passwordReset.mandatory, true);
});
