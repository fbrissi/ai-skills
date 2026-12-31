import { required } from "../fields.ts";
import type { Fields, Kind, Message } from "../types.ts";

/** Reminds a customer of an invoice that was not paid in time. */
export const invoiceOverdue: Kind = {
  audience: "customer",
  channels: ["email"],
  mandatory: true,

  build(fields: Fields): Message {
    const name = required(fields, "name");
    const invoice = required(fields, "invoice");
    const days = required(fields, "days");

    const lines = [
      `Hi ${name},`,
      `We have not received the payment of invoice ${invoice} yet. It was due ${days} days ago.`,
    ];
    if (fields.fee) {
      lines.push(`We added a reminder fee of ${fields.fee}.`);
    }

    return {
      subject: `Invoice ${invoice} is ${days} days overdue`,
      lines,
      action: {
        label: "Pay the invoice",
        path: `/invoices/${encodeURIComponent(invoice)}`,
      },
    };
  },
};
