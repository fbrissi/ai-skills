import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells an agent that a customer opened a closed ticket again. */
export const ticketReopened: Kind = {
  audience: "agent",
  channels: ["app"],
  mandatory: false,

  build(fields: Fields): Message {
    const customer = required(fields, "customer");
    const ticket = required(fields, "ticket");

    const lines = [
      `${customer} opened ticket #${ticket} again.`,
    ];
    if (fields.reason) {
      lines.push(`Reason: ${fields.reason}`);
    }

    return {
      subject: `Ticket #${ticket} is open again`,
      lines,
      action: {
        label: "Open the ticket",
        path: `/tickets/${encodeURIComponent(ticket)}`,
      },
    };
  },
};
