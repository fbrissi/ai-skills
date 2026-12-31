import { required } from "./fields.ts";
import type { Kind } from "./types.ts";

export const kinds: Record<string, Kind> = {
  "password-reset": {
    audience: "customer",
    channels: ["email"],
    mandatory: true,
    build: (fields) => ({
      subject: "Choose a new password",
      lines: [`Hi ${required(fields, "name")},`, "Use the button to choose a new password."],
      action: { label: "Choose a password", path: `/password/${encodeURIComponent(required(fields, "token"))}`, expiresInHours: 1 },
    }),
  },
  "ticket-closed": {
    audience: "customer",
    channels: ["email"],
    mandatory: false,
    build: (fields) => ({
      subject: `Your request #${required(fields, "ticket")} was closed`,
      lines: [`Hi ${required(fields, "name")},`, `We closed your request “${required(fields, "title")}”.`],
    }),
  },
};
