import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells an agent that a colleague mentioned them in a note. */
export const agentMentioned: Kind = {
  audience: "agent",
  channels: ["app"],
  mandatory: false,

  build(fields: Fields): Message {
    const author = required(fields, "author");
    const ticket = required(fields, "ticket");

    const lines = [
      `${author} mentioned you in a note on ticket #${ticket}.`,
    ];
    if (fields.excerpt) {
      lines.push(`“${fields.excerpt}”`);
    }

    return {
      subject: `${author} mentioned you in #${ticket}`,
      lines,
      action: {
        label: "Open the note",
        path: `/tickets/${encodeURIComponent(ticket)}`,
      },
    };
  },
};
