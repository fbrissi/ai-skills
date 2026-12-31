import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

const LINK_HOURS = 24;

/** Tells a customer that the report they asked for can be downloaded. */
export const reportReady: Kind = {
  audience: "customer",
  channels: ["email", "app"],
  mandatory: false,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const title = required(fields, "title");
    const report = required(fields, "report");

    const lines = [
      `Hi ${name},`,
      `The report “${title}” is ready to download.`,
    ];
    if (fields.rows) {
      lines.push(`It has ${fields.rows} rows.`);
    }
    lines.push(`The link works for ${LINK_HOURS} hours.`);

    return {
      subject: `Your report is ready: ${title}`,
      lines,
      action: {
        label: "Download the report",
        path: `/reports/${encodeURIComponent(report)}`,
        expiresInHours: LINK_HOURS,
      },
    };
  },
};
