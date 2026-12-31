import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

const LINK_HOURS = 72;

/** Invites a person to join a support team. */
export const teamInvite: Kind = {
  audience: "agent",
  channels: ["email"],
  mandatory: true,

  build(fields: Fields): Message {
    const inviter = required(fields, "inviter");
    const team = required(fields, "team");
    const token = required(fields, "token");

    const lines = [
      `${inviter} invited you to join the team ${team}.`,
    ];
    if (fields.role) {
      lines.push(`You will join as ${fields.role}.`);
    }
    lines.push(`The link works for ${LINK_HOURS} hours.`);

    return {
      subject: `${inviter} invited you to ${team}`,
      lines,
      action: {
        label: "Join the team",
        path: `/invitations/${encodeURIComponent(token)}`,
        expiresInHours: LINK_HOURS,
      },
    };
  },
};
