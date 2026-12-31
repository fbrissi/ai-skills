import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells a person that their account was locked after too many wrong passwords. */
export const accountLocked: Kind = {
  audience: "customer",
  channels: ["email", "sms"],
  mandatory: true,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const attempts = required(fields, "attempts");

    const lines = [
      `Hi ${name},`,
      `Somebody entered a wrong password ${attempts} times, so we locked your account.`,
    ];
    if (fields.place) {
      lines.push(`The last attempt came from ${fields.place}.`);
    }

    return {
      subject: "Your account is locked",
      lines,
      action: {
        label: "Unlock the account",
        path: "/account/unlock",
      },
    };
  },
};
