import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

const LINK_HOURS = 1;

/** Sends the link to choose a new password. */
export const passwordReset: Kind = {
  audience: "customer",
  channels: ["email"],
  mandatory: true,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const token = required(fields, "token");

    const lines = [
      `Hi ${name},`,
      "Use the button to choose a new password. If you did not ask for it, you can ignore this message.",
    ];
    if (fields.device) {
      lines.push(`The request came from ${fields.device}.`);
    }
    lines.push(`The link works for ${LINK_HOURS} hour.`);

    return {
      subject: "Choose a new password",
      lines,
      action: {
        label: "Choose a password",
        path: `/password/${encodeURIComponent(token)}`,
        expiresInHours: LINK_HOURS,
      },
    };
  },
};
