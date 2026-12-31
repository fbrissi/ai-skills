import assert from "node:assert/strict";
import { test } from "node:test";

import { send } from "./send.ts";
import type { Message } from "./types.ts";

function outbox() {
  const sent: { channel: string; recipient: string; message: Message }[] = [];
  return {
    sent,
    deliver: async (channel: string, recipient: { id: string }, message: Message) => {
      sent.push({ channel, recipient: recipient.id, message });
    },
  };
}

test("sends a kind through its channels", async () => {
  const { sent, deliver } = outbox();

  assert.equal(await send("ticket-closed", { name: "Mia", ticket: "4711", title: "Parcel is late" }, { id: "c1", muted: [] }, deliver), true);
  assert.deepEqual(sent.map(({ channel, recipient }) => [channel, recipient]), [["email", "c1"]]);
  assert.match(sent[0].message.subject, /4711/);
});

test("does not send a muted kind", async () => {
  const { sent, deliver } = outbox();

  assert.equal(await send("ticket-closed", { name: "Mia", ticket: "4711", title: "Parcel is late" }, { id: "c1", muted: ["ticket-closed"] }, deliver), false);
  assert.deepEqual(sent, []);
});

test("sends a mandatory kind to people who muted it", async () => {
  const { sent, deliver } = outbox();

  assert.equal(await send("password-reset", { name: "Mia", token: "k3-9x" }, { id: "c1", muted: ["password-reset"] }, deliver), true);
  assert.equal(sent.length, 1);
});

test("rejects an unknown kind", async () => {
  await assert.rejects(send("birthday", {}, { id: "c1", muted: [] }, outbox().deliver), /Unknown notification kind/);
});

test("sends to every channel in order", async () => {
  const { sent, deliver } = outbox();

  await send("account-locked", { name: "Mia", attempts: "5" }, { id: "c1", muted: [] }, deliver);
  assert.deepEqual(sent.map(({ channel }) => channel), ["email", "sms"]);
});

test("delivers nothing when a field is missing", async () => {
  const { sent, deliver } = outbox();

  await assert.rejects(send("ticket-assigned", { ticket: "4711" }, { id: "a1", muted: [] }, deliver), /"title" is missing/);
  assert.deepEqual(sent, []);
});
