import { retry } from "../lib/retry.ts";
import type { Gateway, Receipt } from "./gateway.ts";

export function charge(gateway: Gateway, orderId: string, amountCents: number): Promise<Receipt> {
  return retry(() => gateway.capture({ orderId, amountCents }), 0);
}

export function receipt(gateway: Gateway, id: string): Promise<Receipt> {
  return retry(() => gateway.receipt(id), 3);
}
