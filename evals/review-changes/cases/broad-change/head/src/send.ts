import { kinds } from "./registry.ts";
import type { Channel, Fields, Message } from "./types.ts";

export interface Recipient {
  id: string;
  muted: string[];
}

export type Deliver = (channel: Channel, recipient: Recipient, message: Message) => Promise<void>;

/** Sends a notification through every channel of its kind. Returns false when the recipient muted the kind. */
export async function send(name: string, fields: Fields, recipient: Recipient, deliver: Deliver): Promise<boolean> {
  const kind = kinds.get(name);
  if (kind === undefined) {
    throw new Error(`Unknown notification kind: ${name}`);
  }
  if (!kind.mandatory && recipient.muted.includes(name)) {
    return false;
  }

  const message = kind.build(fields);
  for (const channel of kind.channels) {
    await deliver(channel, recipient, message);
  }
  return true;
}
