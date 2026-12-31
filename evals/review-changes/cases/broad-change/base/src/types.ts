export type Channel = "email" | "sms" | "app";

export type Fields = Record<string, string | undefined>;

export interface Action {
  label: string;
  path: string;
  /** Hours until the link stops working. A link without it does not expire. */
  expiresInHours?: number;
}

export interface Message {
  subject: string;
  lines: string[];
  action?: Action;
}

export interface Kind {
  audience: "customer" | "agent";
  channels: Channel[];
  /** A mandatory kind is sent to people who muted it. */
  mandatory: boolean;
  build(fields: Fields): Message;
}
