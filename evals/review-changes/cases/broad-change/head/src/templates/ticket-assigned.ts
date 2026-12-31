import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells an agent that a ticket is now theirs. */
export const ticketAssigned: Kind = {
  audience: "agent",
  channels: ["app", "email"],
  mandatory: false,

  build(fields: Fields): Message {
    const ticket = required(fields, "ticket");
    const title = required(fields, "title");

    const lines = [
      `You are now responsible for ticket #${ticket}: ${title}`,
    ];
    if (fields.due) {
      lines.push(`The customer expects an answer by ${fields.due}.`);
    }

    return {
      subject: `Ticket #${ticket} is yours`,
      lines,
      action: {
        label: "Open the ticket",
        path: `/tickets/${encodeURIComponent(ticket)}`,
      },
    };
  },
};
