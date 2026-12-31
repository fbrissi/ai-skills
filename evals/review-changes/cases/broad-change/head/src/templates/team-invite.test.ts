import assert from "node:assert/strict";
import { test } from "node:test";

import { MissingFieldError } from "../fields.ts";
import { renderHtml, renderText } from "../render.ts";
import { teamInvite } from "./team-invite.ts";

const fields = {
  inviter: "Noah",
  team: "Returns",
  token: "j7-2m",
};

test("builds the message", () => {
  const message = teamInvite.build(fields);

  assert.equal(message.subject, "Noah invited you to Returns");
  assert.deepEqual(message.lines, [
    "Noah invited you to join the team Returns.",
    "The link works for 72 hours.",
  ]);
});

test("adds the role when it is known", () => {
  const message = teamInvite.build({ ...fields, role: "reviewer" });

  assert.deepEqual(message.lines, [
    "Noah invited you to join the team Returns.",
    "You will join as reviewer.",
    "The link works for 72 hours.",
  ]);
});

test("links to the right page", () => {
  assert.deepEqual(teamInvite.build(fields).action, {
    label: "Join the team",
    path: "/invitations/j7-2m",
    expiresInHours: 72,
  });
});

test("encodes the token in the link", () => {
  const message = teamInvite.build({ ...fields, token: "a/b c" });

  assert.equal(message.action?.path, "/invitations/a%2Fb%20c");
});

test("renders as plain text", () => {
  const text = renderText(teamInvite.build({ ...fields, role: "reviewer" }), "https://desk.example.com");

  assert.deepEqual(text.split("\n\n"), [
    "Noah invited you to join the team Returns.",
    "You will join as reviewer.",
    "The link works for 72 hours.",
    "Join the team: https://desk.example.com/invitations/j7-2m",
  ]);
});

test("renders as HTML", () => {
  const html = renderHtml(teamInvite.build({ ...fields, role: "reviewer" }), "https://desk.example.com");

  assert.deepEqual(html.split("\n"), [
    "<p>Noah invited you to join the team Returns.</p>",
    "<p>You will join as reviewer.</p>",
    "<p>The link works for 72 hours.</p>",
    "<p><a href=\"https://desk.example.com/invitations/j7-2m\">Join the team</a></p>",
  ]);
});

test("needs every field", () => {
  for (const name of Object.keys(fields)) {
    assert.throws(() => teamInvite.build({ ...fields, [name]: undefined }), MissingFieldError, name);
  }
});

test("goes to agents", () => {
  assert.equal(teamInvite.audience, "agent");
  assert.deepEqual(teamInvite.channels, ["email"]);
  assert.equal(teamInvite.mandatory, true);
});
