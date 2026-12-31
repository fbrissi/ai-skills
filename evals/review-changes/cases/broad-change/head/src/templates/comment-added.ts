import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells a customer that there is an answer to their ticket. */
export const commentAdded: Kind = {
  audience: "customer",
  channels: ["email", "app"],
  mandatory: false,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const agent = required(fields, "agent");
    const ticket = required(fields, "ticket");

    const lines = [
      `Hi ${name},`,
      `${agent} answered your request.`,
    ];
    if (fields.excerpt) {
      lines.push(`“${fields.excerpt}”`);
    }

    return {
      subject: `${agent} answered your request #${ticket}`,
      lines,
      action: {
        label: "Read the answer",
        path: `/requests/${encodeURIComponent(ticket)}`,
      },
    };
  },
};
