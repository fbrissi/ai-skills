import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells a customer that their request was closed. */
export const ticketClosed: Kind = {
  audience: "customer",
  channels: ["email"],
  mandatory: false,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const ticket = required(fields, "ticket");
    const title = required(fields, "title");

    const lines = [
      `Hi ${name},`,
      `We closed your request “${title}”. Answer this message to open it again.`,
    ];
    if (fields.solution) {
      lines.push(fields.solution);
    }

    return {
      subject: `Your request #${ticket} was closed`,
      lines,
      action: {
        label: "See the request",
        path: `/requests/${encodeURIComponent(ticket)}`,
      },
    };
  },
};
