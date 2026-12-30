import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Tells a customer that two of their requests continue as one. */
export const ticketMerged: Kind = {
  audience: "customer",
  channels: ["email", "app"],
  mandatory: false,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const ticket = required(fields, "ticket");
    const target = required(fields, "target");

    const lines = [
      `Hi ${name},`,
      `Your requests #${ticket} and #${target} are about the same topic, so we continue in #${target}.`,
    ];
    if (fields.agent) {
      lines.push(`${fields.agent} takes care of it.`);
    }

    return {
      subject: `Your request #${ticket} continues as #${target}`,
      lines,
      action: {
        label: "See the request",
        path: `/requests/${encodeURIComponent(target)}`,
      },
    };
  },
};
